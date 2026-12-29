package geometry

import (
	"bufio"
	"bytes"
	"math"
	"strconv"
)

type point [3]float64
type triangle [3]uint32

// Bambu writes millions of consecutive empty XML elements with a fixed
// attribute order. Consume just this exact grammar inside a list.
// Leave the first different element untouched for encoding/xml (which reads
// bytes directly from the same bufio.Reader). Both paths share validation.
func (p *project) records(r *bufio.Reader, obj *object, scale float64, vertices bool) error {
	keys := [3]string{`<triangle v1="`, ` v2="`, ` v3="`}
	if vertices {
		keys = [3]string{`<vertex x="`, ` y="`, ` z="`}
	}
	for {
		buf, _ := r.Peek(256)
		rest := bytes.TrimLeft(buf, " \t\r\n")
		var fields [3]string
		for i, prefix := range keys {
			if !bytes.HasPrefix(rest, []byte(prefix)) {
				return nil
			}
			rest = rest[len(prefix):]
			end := bytes.IndexByte(rest, '"')
			if end < 0 || end > 32 || bytes.IndexByte(rest[:end], '&') >= 0 {
				return nil
			}
			fields[i] = string(rest[:end])
			rest = rest[end+1:]
		}
		if !vertices && bytes.HasPrefix(rest, []byte(` paint_color="`)) {
			rest = rest[len(` paint_color="`):]
			end := bytes.IndexByte(rest, '"')
			if end < 0 {
				return nil
			}
			for _, c := range rest[:end] {
				if !(c >= '0' && c <= '9' || c >= 'A' && c <= 'F' || c >= 'a' && c <= 'f') {
					return nil
				}
			}
			p.painted = true
			rest = rest[end+1:]
		}
		rest = bytes.TrimLeft(rest, " \t\r\n")
		if !bytes.HasPrefix(rest, []byte("/>")) {
			return nil
		}
		_, _ = r.Discard(len(buf) - len(rest) + 2)
		if vertices {
			if err := p.vertex(obj, fields, scale); err != nil {
				return err
			}
		} else if err := p.triangle(obj, fields, 0); err != nil {
			return err
		}
	}
}

func (p *project) vertex(obj *object, fields [3]string, scale float64) error {
	if p.vertices >= maxVertices {
		return invalid
	}
	var v point
	for i, s := range fields {
		x, err := strconv.ParseFloat(s, 64)
		v[i] = x * scale
		if err != nil || !finite(v[i]) || math.Abs(v[i]) > 1e6 {
			return invalid
		}
	}
	p.vertices++
	obj.vertices = append(obj.vertices, v)
	return nil
}

func (p *project) triangle(obj *object, fields [3]string, slot byte) error {
	if p.faces >= maxTriangles {
		return invalid
	}
	var face triangle
	for i, s := range fields {
		idx, err := strconv.Atoi(s)
		if err != nil || idx < 0 || idx >= len(obj.vertices) {
			return invalid
		}
		face[i] = uint32(idx)
	}
	if slot != 0 && obj.slots == nil {
		obj.slots = make([]byte, len(obj.faces))
	}
	if obj.slots != nil {
		obj.slots = append(obj.slots, slot)
	}
	p.faces++
	obj.faces = append(obj.faces, face)
	return nil
}
