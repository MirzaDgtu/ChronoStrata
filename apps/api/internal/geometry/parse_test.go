package geometry

import (
	"archive/zip"
	"bytes"
	"encoding/binary"
	"math"
	"reflect"
	"strings"
	"testing"
)

func TestBinarySTL(t *testing.T) {
	b := make([]byte, 134)
	binary.LittleEndian.PutUint32(b[80:], 1)
	for i, f := range []float32{0, 0, 0, 10, 0, 0, 0, 20, 3} {
		binary.LittleEndian.PutUint32(b[96+i*4:], math.Float32bits(f))
	}
	m, err := Parse(b)
	if err != nil || m.Parts[0].Size != [3]float64{10, 20, 3} || len(m.Positions) != 9 || len(m.Views) < 2 {
		t.Fatalf("invalid preview: %v", err)
	}
	copy(b, "STLB ATF 10.13.0.1454 COLOR=\xa0\xa0\xa0\xff")
	binary.LittleEndian.PutUint16(b[132:], 0x4e73)
	withAttributes, err := Parse(b)
	if err != nil {
		t.Fatalf("binary STL with facet attributes: %v", err)
	}
	if !reflect.DeepEqual(withAttributes, m) {
		t.Fatal("facet attributes changed the imported model")
	}
	for _, bad := range [][]byte{b[:133], append(b, 0), []byte("PKbroken"), []byte("solid bad")} {
		if _, err := Parse(bad); err == nil {
			t.Fatal("accepted invalid model")
		}
	}
	binary.LittleEndian.PutUint32(b[96:], 0x7fc00000)
	if _, err := Parse(b); err == nil {
		t.Fatal("accepted NaN")
	}
}

func Test3MF(t *testing.T) {
	xml := `<model unit="inch"><resources><object id="1"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="2" z="3"/></vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object></resources><build><item objectid="1"/></build></model>`
	archive := func(data string) []byte {
		var b bytes.Buffer
		z := zip.NewWriter(&b)
		w, _ := z.Create("3D/3dmodel.model")
		_, _ = w.Write([]byte(data))
		w, _ = z.Create("Metadata/machine.gcode")
		_, _ = w.Write([]byte("ignored"))
		if err := z.Close(); err != nil {
			t.Fatal(err)
		}
		return b.Bytes()
	}
	painted := strings.Replace(xml, `<object id="1">`, `<basematerials id="2"><base displaycolor="#ff0000"/><base displaycolor="#0000ff"/></basematerials><object id="1" pid="2" pindex="0">`, 1)
	painted = strings.Replace(painted, "</triangles>", `<triangle v1="0" v2="2" v3="1" pid="2" p1="1"/></triangles>`, 1)
	colored, err := Parse(archive(painted))
	if err != nil || colored.Parts[0].Color != "#ff0000" || !bytes.Equal(colored.FaceSlots, []byte{0, 1}) || colored.FaceColors[0] != "#0000ff" {
		t.Fatal("lost 3MF colors", err)
	}
	m, err := Parse(archive(xml))
	if err != nil || m.Parts[0].Size[0] != 25.4 {
		t.Fatalf("3MF: %v", err)
	}
	for _, bad := range []string{strings.Replace(xml, "<triangle ", "<triangle pid=\"4\" ", 1), strings.Replace(xml, "<item ", "<item transform=\"bad\" ", 1), strings.Repeat(" ", poolThreshold+1)} {
		if _, err := Parse(archive(bad)); err == nil {
			t.Fatal("unsafe archive accepted")
		}
	}
}
