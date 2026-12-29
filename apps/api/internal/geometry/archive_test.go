package geometry

import (
	"archive/zip"
	"bytes"
	"fmt"
	"math"
	"reflect"
	"slices"
	"strings"
	"testing"
)

const projectHeader = `<model xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p">`
const componentMesh = `<object id="1"><mesh><vertices>
 <vertex x="0" y="0" z="0"/>
 <vertex x="1" y="0" z="0"/>
 <vertex x="0" y="2" z="3"/>
</vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object>`

func projectZip(t *testing.T, root string, external map[string]string) []byte {
	t.Helper()
	var b bytes.Buffer
	z := zip.NewWriter(&b)
	write := func(name, value string) {
		w, err := z.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = w.Write([]byte(value)); err != nil {
			t.Fatal(err)
		}
	}
	write("3D/3dmodel.model", root)
	for name, model := range external {
		write(name, model)
	}
	if err := z.Close(); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

func TestProjectBuildInstances(t *testing.T) {
	const root = projectHeader + `<resources>
 <object id="1"><components>
 <component p:path="/3D/Objects/base.model" objectid="1" transform="2 0 0 0 2 0 0 0 2 1 0 0"/>
 <component p:path="Objects/other.model" objectid="1"/>
 </components></object>
 <object id="2"><components><component objectid="1" transform="1 0 0 0 1 0 0 0 1 0 1 0"/></components></object>
 </resources><build p:UUID="shared">
 <item objectid="2" transform="0 1 0 -1 0 0 0 0 1 10 20 30" printable="1" p:UUID="repeated"/>
 <item objectid="2" transform="1 0 0 0 1 0 0 0 1 100 0 0" p:UUID="repeated"/>
 </build></model>`
	const mesh = projectHeader + "<resources>" + componentMesh + "</resources><build/></model>"
	m, err := Parse(projectZip(t, root, map[string]string{
		"3D/Objects/base.model":   strings.Replace(mesh, `v3="2"`, `v3="2" paint_color="8"`, 1),
		"3D/Objects/other.model":  mesh,
		"3D/Objects/unused.model": "<model><resources/><build/></model>",
	}))
	if err != nil {
		t.Fatal(err)
	}
	want := []float64{9, 21, 30, 9, 23, 30, 5, 21, 36, 9, 20, 30, 9, 21, 30, 7, 20, 33, 101, 1, 0, 103, 1, 0, 101, 5, 6, 100, 1, 0, 101, 1, 0, 100, 3, 3}
	if !reflect.DeepEqual(m.Positions, want) || len(m.Parts) != 2 || m.Parts[0].Count != 6 || m.Parts[1].Start != 6 || m.Parts[0].Size != [3]float64{4, 3, 6} || len(m.Views) != 3 || !slices.Contains(m.Warnings, "3mf_paint_ignored") {
		t.Fatalf("parts=%+v positions=%v warnings=%v", m.Parts, m.Positions, m.Warnings)
	}
}

func TestInlineBuildOrderAndUnits(t *testing.T) {
	xml := `<model unit="inch"><resources>` + componentMesh + `</resources><build>
 <item objectid="1" transform="1 0 0 0 1 0 0 0 1 2 0 0"/>
 <item objectid="1"/></build></model>`
	m, err := Parse(projectZip(t, xml, nil))
	if err != nil || len(m.Parts) != 2 || m.Positions[0] != 50.8 || m.Positions[9] != 0 || math.Abs(m.Parts[1].Size[2]-76.2) > 1e-9 {
		t.Fatalf("wrong build %v %+v", err, m.Parts)
	}
}

func TestRejectInvalidProject(t *testing.T) {
	const root = projectHeader + `<resources><object id="2"><components><component objectid="1" p:path="/3D/Objects/a.model"/></components></object></resources><build><item objectid="2"/></build></model>`
	const external = `<model><resources>` + componentMesh + `</resources></model>`
	for _, tc := range []struct{ name, from, to string }{
		{"external URL", "/3D/Objects", "https://example.org"},
		{"traversal", "/3D/Objects", "/3D/../3D/Objects"},
		{"missing target", "a.model", "b.model"},
		{"cycle", `objectid="1" p:path="/3D/Objects/a.model"`, `objectid="2"`},
		{"extension", `requiredextensions="p"`, `requiredextensions="p x"`},
		{"spoofed namespace", "production/2015", "unknown/2015"},
		{"nonfinite", "<item ", `<item transform="1 0 0 0 1 0 0 0 1 NaN 2 3" `},
		{"over limit", `<item objectid="2"/>`, strings.Repeat(`<item objectid="2"/>`, 33)},
		{"mixed geometry", "<components>", `<mesh/><components>`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := Parse(projectZip(t, strings.Replace(root, tc.from, tc.to, 1), map[string]string{"3D/Objects/a.model": external})); err == nil {
				t.Fatal("unsafe assembly accepted")
			}
		})
	}
	for _, tc := range []struct{ name, from, to string }{
		{"index", `v3="2"`, `v3="4"`}, {"coordinate", `x="0"`, `x="Inf"`}, {"property", `v3="2"`, `v3="2" pid="4"`}, {"duplicate", `x="0"`, `x="0" x="2"`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := Parse(projectZip(t, root, map[string]string{"3D/Objects/a.model": strings.Replace(external, tc.from, tc.to, 1)})); err == nil {
				t.Fatal("invalid mesh accepted")
			}
		})
	}
}

func TestLargeAssemblyPreview(t *testing.T) {
	const face = `<triangle v1="0" v2="1" v3="2"/>`
	const painted = `<triangle v1="0" v2="1" v3="2" paint_color="8"/>`
	// Cross the former XML limit, then reuse these two meshes for every item.
	obj := strings.Replace(componentMesh, face, strings.Repeat(painted, 280_000), 1)
	other := strings.Replace(componentMesh, `id="1"`, `id="2"`, 1)
	external := projectHeader + "<resources>" + obj + other + "</resources><build/></model>"
	var build strings.Builder
	for i := range 29 {
		fmt.Fprintf(&build, `<item objectid="3" transform="1 0 0 0 1 0 0 0 1 %d 0 0" printable="1"/>`, i*10)
	}
	root := projectHeader + `<resources><object id="3"><components>
 <component p:path="/3D/Objects/pair.model" objectid="1"/>
 <component p:path="/3D/Objects/pair.model" objectid="2" transform="1 0 0 0 1 0 0 0 1 4 0 0"/>
 </components></object></resources><build>` + build.String() + "</build></model>"
	m, err := Parse(projectZip(t, root, map[string]string{"3D/Objects/pair.model": external}))
	if err != nil || len(m.Parts) != 29 || !slices.Contains(m.Warnings, "3mf_preview_only") || len(m.PositionsF32) == 0 || len(m.PositionsF32) > maxPreviewFaces*36 || len(m.Views) != 3 {
		t.Fatalf("invalid preview %v %d parts %d bytes", err, len(m.Parts), len(m.PositionsF32))
	}
	if err := m.UnpackPositions(); err != nil {
		t.Fatal(err)
	}
	for i, part := range m.Parts {
		if part.Start != i*6 || part.Count != 6 || part.Size != [3]float64{5, 2, 3} || m.Positions[part.Start*3] != float64(i*10) || m.Positions[part.Start*3+9] != float64(i*10+4) {
			t.Fatalf("wrong placement of instance %d: %+v", i, part)
		}
	}
}

func TestMeshXMLBoundaries(t *testing.T) {
	parse := func(obj string) (Model, error) {
		root := `<model><resources>` + obj + `</resources><build><item objectid="1"/></build></model>`
		return Parse(projectZip(t, root, nil))
	}
	for _, list := range []string{"vertices", "triangles"} {
		t.Run(list, func(t *testing.T) {
			misplaced := strings.Replace(componentMesh, "<"+list+">", "<"+list+"/>", 1)
			misplaced = strings.Replace(misplaced, "</"+list+">", "", 1)
			if _, err := parse(misplaced); err == nil {
				t.Fatal("element outside its container")
			}
		})
	}
	t.Run("character reference", func(t *testing.T) {
		escaped := strings.Replace(componentMesh, `x="1"`, `x="&#49;"`, 1)
		if m, err := parse(escaped); err != nil || m.Parts[0].Size[0] != 1 {
			t.Fatal("lost encoded coordinate", err)
		}
	})
}

func TestRejectOversizedModelParts(t *testing.T) {
	var b bytes.Buffer
	z := zip.NewWriter(&b)
	w, err := z.Create("3D/3dmodel.model")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = w.Write([]byte(`<model><resources>` + componentMesh + `</resources><build><item objectid="1"/></build></model>`)); err != nil {
		t.Fatal(err)
	}
	// Even an unreferenced part counts against the cumulative expansion limit.
	if _, err := z.CreateRaw(&zip.FileHeader{Name: "3D/Objects/unused.model", UncompressedSize64: maxProjectXML}); err != nil {
		t.Fatal(err)
	}
	if err = z.Close(); err != nil {
		t.Fatal(err)
	}
	if _, err = Parse(b.Bytes()); err == nil {
		t.Fatal("oversized archive accepted")
	}
}
