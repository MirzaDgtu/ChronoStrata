package access

import (
	"archive/zip"
	"bufio"
	"bytes"
	"encoding/xml"
	"fmt"
	"regexp"
	"strings"
)

var hexColor = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

func displayColor(label string) string {
	_, name, ok := strings.Cut(label, " · ")
	if !ok {
		name = label
	}
	if hexColor.MatchString(name) {
		return name
	}
	switch strings.ToLower(strings.TrimSpace(name)) {
	case "синий", "blue":
		return "#3365CE"
	case "красный", "red":
		return "#D74546"
	case "оранжевый", "orange":
		return "#FF621E"
	case "зелёный", "зеленый", "green":
		return "#37936A"
	case "белый", "white":
		return "#FAFAFA"
	case "чёрный", "черный", "black":
		return "#343538"
	default:
		return "#A8AAAF"
	}
}

// Generate a plain 3MF Core mesh. No printer commands or uploaded profiles.
func colorModel(v []float64, faces []byte, labels []string) ([]byte, error) {
	var out bytes.Buffer
	z := zip.NewWriter(&out)
	for name, body := range map[string]string{
		"[Content_Types].xml": `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`,
		"_rels/.rels":         `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`,
	} {
		f, err := z.Create(name)
		if err != nil {
			return nil, err
		}
		if _, err = f.Write([]byte(body)); err != nil {
			return nil, err
		}
	}
	f, err := z.Create("3D/3dmodel.model")
	if err != nil {
		return nil, err
	}
	w := bufio.NewWriter(f)
	fmt.Fprint(w, `<model unit="millimeter" xml:lang="ru-RU" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><basematerials id="1">`)
	for i, label := range labels {
		fmt.Fprintf(w, `<base name="%d. `, i+1)
		if err := xml.EscapeText(w, []byte(label)); err != nil {
			return nil, err
		}
		fmt.Fprintf(w, `" displaycolor="%s"/>`, displayColor(label))
	}
	fmt.Fprint(w, `</basematerials><object id="2" type="model" pid="1" pindex="0"><mesh><vertices>`)
	index := make(map[[3]float64]int)
	ids := make([]int, len(v)/3)
	for i := range ids {
		xyz := [3]float64(v[3*i : 3*i+3])
		id, ok := index[xyz]
		if !ok {
			id = len(index)
			index[xyz] = id
			fmt.Fprintf(w, `<vertex x="%g" y="%g" z="%g"/>`, xyz[0], xyz[1], xyz[2])
		}
		ids[i] = id
	}
	fmt.Fprint(w, "</vertices><triangles>")
	for i := 0; i < len(ids); i += 3 {
		var slot byte
		if faces != nil {
			slot = faces[i/3]
		}
		fmt.Fprintf(w, `<triangle v1="%d" v2="%d" v3="%d" pid="1" p1="%d"/>`, ids[i], ids[i+1], ids[i+2], slot)
	}
	fmt.Fprint(w, `</triangles></mesh></object></resources><build><item objectid="2"/></build></model>`)
	if err = w.Flush(); err != nil {
		return nil, err
	}
	if err = z.Close(); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}
