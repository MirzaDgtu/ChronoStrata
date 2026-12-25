package geometry

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"io"
	"regexp"
	"strconv"
	"strings"
)

var rgb = regexp.MustCompile("^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$")

// Support uniform object colors or a single mesh with base material per face. Reject
// properties and assembly transforms that would be lost during conversion.
func (m *Model) archive(b []byte) error {
	z, err := zip.NewReader(bytes.NewReader(b), int64(len(b)))
	if err != nil || len(z.File) > 128 {
		return invalid
	}
	var model *zip.File
	for _, f := range z.File {
		if strings.HasSuffix(strings.ToLower(f.Name), ".model") {
			if model != nil || f.UncompressedSize64 > maxXML {
				return invalid
			}
			model = f
		}
	}
	if model == nil {
		return invalid
	}
	f, err := model.Open()
	if err != nil {
		return invalid
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, maxXML+1))
	if err != nil || len(data) > maxXML {
		return invalid
	}
	d := xml.NewDecoder(bytes.NewReader(data))
	scale := 0.0
	colors := map[string][]string{}
	objects := map[string]bool{}
	var vertices [][3]float64
	var group, color, objectGroup string
	start := -1
	path := ""
	for {
		token, err := d.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			return invalid
		}
		switch e := token.(type) {
		case xml.StartElement:
			path += "/" + e.Name.Local
			attrs := map[string]string{}
			for _, a := range e.Attr {
				k := a.Name.Local
				if a.Name.Space == "xmlns" {
					continue
				}
				if _, ok := attrs[k]; ok {
					return invalid
				}
				attrs[k] = a.Value
			}
			switch path {
			case "/model":
				if scale != 0 || attrs["requiredextensions"] != "" {
					return invalid
				}
				scale = map[string]float64{"": 1, "millimeter": 1, "inch": 25.4, "centimeter": 10, "meter": 1000, "micron": 0.001}[attrs["unit"]]
				if scale == 0 {
					return invalid
				}
			case "/model/resources", "/model/build", "/model/metadata", "/model/resources/object/mesh", "/model/resources/object/mesh/vertices", "/model/resources/object/mesh/triangles":
			case "/model/resources/basematerials":
				group = attrs["id"]
				if group == "" || colors[group] != nil {
					return invalid
				}
				colors[group] = []string{}
			case "/model/resources/basematerials/base":
				if !rgb.MatchString(attrs["displaycolor"]) {
					return invalid
				}
				colors[group] = append(colors[group], attrs["displaycolor"])
			case "/model/resources/object":
				id := attrs["id"]
				if id == "" || objects[id] || len(objects) >= 32 {
					return invalid
				}
				objects[id] = true
				start = len(m.Positions)
				vertices = nil
				objectGroup = attrs["pid"]
				color = ""
				if attrs["pid"] != "" || attrs["pindex"] != "" {
					idx, err := strconv.Atoi(attrs["pindex"])
					palette := colors[attrs["pid"]]
					if err != nil || idx < 0 || idx >= len(palette) {
						return invalid
					}
					color = palette[idx]
				}
			case "/model/resources/object/mesh/vertices/vertex":
				if len(vertices) >= maxFaces*3 || len(attrs) != 3 {
					return invalid
				}
				var v [3]float64
				for j, k := range []string{"x", "y", "z"} {
					n, err := strconv.ParseFloat(attrs[k], 64)
					if err != nil {
						return invalid
					}
					v[j] = n * scale
				}
				vertices = append(vertices, v)
			case "/model/resources/object/mesh/triangles/triangle":
				if len(m.Positions) >= maxFaces*9 {
					return invalid
				}
				slot := byte(0)
				if len(attrs) != 3 {
					if len(attrs) != 5 || objectGroup == "" || attrs["pid"] != objectGroup || len(m.Parts) != 0 {
						return invalid
					}
					idx, err := strconv.Atoi(attrs["p1"])
					palette := colors[objectGroup]
					if err != nil || idx < 0 || idx >= len(palette) {
						return invalid
					}
					if c := palette[idx]; c != color {
						for i, known := range m.FaceColors {
							if known == c {
								slot = byte(i + 1)
							}
						}
						if slot == 0 {
							if len(m.FaceColors) >= 3 {
								return invalid
							}
							m.FaceColors = append(m.FaceColors, c)
							slot = byte(len(m.FaceColors))
						}
						if m.FaceSlots == nil {
							m.FaceSlots = make([]byte, len(m.Positions)/9)
						}
					}
				}
				if m.FaceSlots != nil {
					m.FaceSlots = append(m.FaceSlots, slot)
				}
				for _, k := range []string{"v1", "v2", "v3"} {
					idx, err := strconv.Atoi(attrs[k])
					if err != nil || idx < 0 || idx >= len(vertices) {
						return invalid
					}
					m.Positions = append(m.Positions, vertices[idx][:]...)
				}
			case "/model/build/item":
				if len(attrs) != 1 || !objects[attrs["objectid"]] {
					return invalid
				}
				delete(objects, attrs["objectid"])
			default:
				return invalid
			}
		case xml.EndElement:
			if path == "/model/resources/object" {
				if err := m.finish(start, color); err != nil {
					return err
				}
			}
			path = path[:strings.LastIndexByte(path, '/')]
		case xml.Directive:
			return invalid
		}
	}
	if len(objects) != 0 || len(m.Parts) == 0 || len(m.Parts) > 32 || (len(m.FaceSlots) > 0 && len(m.Parts) != 1) {
		return invalid
	}
	return nil
}
