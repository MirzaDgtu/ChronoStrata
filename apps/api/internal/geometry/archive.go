package geometry

import (
	"archive/zip"
	"bufio"
	"bytes"
	"encoding/xml"
	"io"
	"io/fs"
	"math"
	"path"
	"regexp"
	"strconv"
	"strings"
)

const (
	production    = "http://schemas.microsoft.com/3dmanufacturing/production/2015/06"
	maxProjectXML = 256 << 20
	poolThreshold = 12 << 20
	maxVertices   = 1_500_000
	maxTriangles  = 3_000_000
	maxParts      = 32
	// PreviewOnly marks geometry that must never be used for production.
	PreviewOnly = "3mf_preview_only"
)

var rgb = regexp.MustCompile("^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$")

// IDs are local to a model part. A build may reference the same object many times.
type objectKey struct{ file, id string }
type reference struct {
	key       objectKey
	transform matrix
}
type object struct {
	components []reference
	vertices   []point
	faces      []triangle
	color      string
	slots      []byte
}
type project struct {
	vertexPool             []point
	facePool               []triangle
	files                  map[string]*zip.File
	objects                map[objectKey]*object
	build                  []reference
	loaded                 map[string]bool
	vertices, faces, links int
	painted                bool
}

// Only follow in-package model references. Ignore slicer profiles, images and toolpaths.
func (m *Model) archive(b []byte) error {
	z, err := zip.NewReader(bytes.NewReader(b), int64(len(b)))
	if err != nil || len(z.File) > 128 {
		return invalid
	}
	p := project{files: map[string]*zip.File{}, objects: map[objectKey]*object{}, loaded: map[string]bool{}}
	var root, only string
	var size uint64
	for _, f := range z.File {
		if !strings.HasSuffix(strings.ToLower(f.Name), ".model") {
			continue
		}
		if !validName(f.Name) || p.files[f.Name] != nil || f.UncompressedSize64 > maxProjectXML-size {
			return invalid
		}
		size += f.UncompressedSize64
		p.files[f.Name] = f
		only = f.Name
		if strings.EqualFold(f.Name, "3D/3dmodel.model") {
			if root != "" {
				return invalid
			}
			root = f.Name
		}
	}
	if len(p.files) == 1 {
		root = only
	}
	if root == "" {
		return invalid
	}
	// Repeated growth of a multi-million-element slice would exhaust the
	// WASI heap. Share a single bounded pair of buffers across large XML parts.
	if size > poolThreshold {
		// Each numeric record needs at least 24 bytes of XML.
		p.vertexPool = make([]point, min(maxVertices, size/24))
		p.facePool = make([]triangle, min(maxTriangles, size/24))
	}
	if p.read(m, root, true) != nil || len(p.build) == 0 {
		return invalid
	}
	return p.assemble(m)
}

func validName(name string) bool {
	return fs.ValidPath(name) && !strings.ContainsAny(name, `\:?#%`) && name != "."
}

// Stream XML directly from the checked ZIP entry. Reading through EOF also
// validates the CRC and actual size. Never materialize the expanded document.
func (p *project) read(m *Model, name string, root bool) error {
	f := p.files[name]
	if f == nil {
		return invalid
	}
	r, err := f.Open()
	if err != nil {
		return invalid
	}
	defer r.Close()
	p.loaded[name] = true
	br := bufio.NewReaderSize(io.LimitReader(r, int64(f.UncompressedSize64)+1), 64<<10)
	d := xml.NewDecoder(br)
	var scale float64
	colors := map[string][]string{}
	var group, objectGroup, element string
	var obj *object
	var isMesh bool
	for {
		t, err := d.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			return invalid
		}
		switch e := t.(type) {
		case xml.StartElement:
			element += "/" + e.Name.Local
			attrs := map[string]string{}
			for _, a := range e.Attr {
				if a.Name.Space == "xmlns" || a.Name.Space == production && a.Name.Local == "UUID" {
					continue
				}
				k := a.Name.Local
				if k == "path" && a.Name.Space != production {
					return invalid
				}
				if _, exists := attrs[k]; exists {
					return invalid
				}
				attrs[k] = a.Value
			}
			switch element {
			case "/model":
				if scale != 0 {
					return invalid
				}
				if !supportedExtensions(e, attrs["requiredextensions"]) {
					return invalid
				}
				scale = map[string]float64{"": 1, "millimeter": 1, "inch": 25.4, "centimeter": 10, "meter": 1000, "micron": 0.001}[attrs["unit"]]
				if scale == 0 {
					return invalid
				}
			case "/model/resources", "/model/build", "/model/metadata":
			case "/model/resources/basematerials":
				group = attrs["id"]
				if group == "" || colors[group] != nil || len(colors) >= 128 {
					return invalid
				}
				colors[group] = []string{}
			case "/model/resources/basematerials/base":
				if !rgb.MatchString(attrs["displaycolor"]) || len(colors[group]) >= 1024 {
					return invalid
				}
				colors[group] = append(colors[group], attrs["displaycolor"])
			case "/model/resources/object":
				key := objectKey{name, attrs["id"]}
				if key.id == "" || p.objects[key] != nil || len(p.objects) >= 256 {
					return invalid
				}
				obj = &object{}
				p.objects[key] = obj
				isMesh = false
				objectGroup = attrs["pid"]
				if objectGroup != "" || attrs["pindex"] != "" {
					idx, err := strconv.Atoi(attrs["pindex"])
					palette := colors[objectGroup]
					if err != nil || idx < 0 || idx >= len(palette) {
						return invalid
					}
					obj.color = palette[idx]
				}
			case "/model/resources/object/components":
				if isMesh || obj.components != nil || obj.color != "" {
					return invalid
				}
				obj.components = []reference{}
			case "/model/resources/object/mesh":
				if isMesh || obj.components != nil {
					return invalid
				}
				isMesh = true
			case "/model/resources/object/mesh/vertices":
				if obj.vertices != nil {
					return invalid
				}
				if p.vertexPool != nil {
					obj.vertices = p.vertexPool[p.vertices:p.vertices]
				}
			case "/model/resources/object/mesh/triangles":
				if len(obj.vertices) == 0 || obj.faces != nil {
					return invalid
				}
				if p.facePool != nil {
					obj.faces = p.facePool[p.faces:p.faces]
				}
			case "/model/resources/object/mesh/vertices/vertex":
				if len(attrs) != 3 || p.vertex(obj, [3]string{attrs["x"], attrs["y"], attrs["z"]}, scale) != nil {
					return invalid
				}
			case "/model/resources/object/mesh/triangles/triangle":
				if _, ok := attrs["paint_color"]; ok {
					p.painted = true
					delete(attrs, "paint_color")
				}
				slot, err := m.faceSlot(attrs, objectGroup, colors[objectGroup], obj.color)
				if err != nil {
					return err
				}
				if err := p.triangle(obj, [3]string{attrs["v1"], attrs["v2"], attrs["v3"]}, slot); err != nil {
					return err
				}
			case "/model/build/item", "/model/resources/object/components/component":
				item := element == "/model/build/item"
				if item && !root {
					return invalid
				}
				ref, err := parseReference(attrs, name, scale, item)
				if err != nil {
					return err
				}
				if item {
					if len(p.build) >= maxParts {
						return invalid
					}
					p.build = append(p.build, ref)
				} else {
					if p.links >= 1024 {
						return invalid
					}
					p.links++
					obj.components = append(obj.components, ref)
				}
			default:
				return invalid
			}
		case xml.EndElement:
			switch element {
			case "/model/resources/object/mesh/vertices/vertex", "/model/resources/object/mesh/triangles/triangle":
				// Start only after one complete child. On a self-closing list
				// the next byte belongs to a sibling, not to the list.
				if err := p.records(br, obj, scale, e.Name.Local == "vertex"); err != nil {
					return err
				}
			case "/model/resources/object":
				if len(obj.faces) == 0 && len(obj.components) == 0 {
					return invalid
				}
			}
			element = element[:strings.LastIndexByte(element, '/')]
		case xml.Directive:
			return invalid
		}
	}
	if scale == 0 {
		return invalid
	}
	return nil
}

func supportedExtensions(model xml.StartElement, required string) bool {
	prefixes := map[string]bool{}
	for _, a := range model.Attr {
		if a.Name.Space == "xmlns" && a.Value == production {
			prefixes[a.Name.Local] = true
		}
	}
	for _, prefix := range strings.Fields(required) {
		if !prefixes[prefix] {
			return false
		}
	}
	return true
}

func parseReference(attrs map[string]string, file string, scale float64, item bool) (reference, error) {
	ref := reference{key: objectKey{file, attrs["objectid"]}, transform: identity}
	if ref.key.id == "" {
		return reference{}, invalid
	}
	for key, value := range attrs {
		switch key {
		case "objectid":
		case "path":
			name := strings.TrimPrefix(value, "/")
			if !validName(name) {
				return reference{}, invalid
			}
			if name == value {
				name = path.Join(path.Dir(file), name)
			}
			ref.key.file = name
		case "printable":
			if !item || (value != "1" && value != "true") {
				return reference{}, invalid
			}
		case "transform":
			fields := strings.Fields(value)
			if len(fields) != 12 {
				return reference{}, invalid
			}
			for i, field := range fields {
				x, err := strconv.ParseFloat(field, 64)
				if err != nil || !finite(x) {
					return reference{}, invalid
				}
				if i >= 9 {
					x *= scale
				}
				ref.transform[i] = x
			}
		default:
			return reference{}, invalid
		}
	}
	return ref, nil
}

func finite(x float64) bool { return !math.IsNaN(x) && !math.IsInf(x, 0) }

// Core base material slots are supported for a single printable mesh.
func (m *Model) faceSlot(attrs map[string]string, group string, palette []string, base string) (byte, error) {
	if len(attrs) == 3 {
		return 0, nil
	}
	if len(attrs) != 5 || group == "" || attrs["pid"] != group {
		return 0, invalid
	}
	index, err := strconv.Atoi(attrs["p1"])
	if err != nil || index < 0 || index >= len(palette) {
		return 0, invalid
	}
	color := palette[index]
	if color == base {
		return 0, nil
	}
	for i, known := range m.FaceColors {
		if known == color {
			return byte(i + 1), nil
		}
	}
	if len(m.FaceColors) >= 3 {
		return 0, invalid
	}
	m.FaceColors = append(m.FaceColors, color)
	return byte(len(m.FaceColors)), nil
}
