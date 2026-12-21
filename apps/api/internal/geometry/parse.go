// Package geometry runs inside the WASI sandbox. It has no storage credentials.
package geometry

import (
	"bytes"
	"encoding/binary"
	"errors"
	"math"
	"strconv"
	"strings"
)

const maxFaces = 100000
const maxXML = 12 << 20

var invalid = errors.New("invalid or unsupported geometry")

type Part struct {
	ID    string     `json:"partId"`
	Size  [3]float64 `json:"sizeMm"`
	Start int        `json:"start"`
	Count int        `json:"count"`
	Color string     `json:"color,omitempty"`
}
type Model struct {
	Parts     []Part    `json:"parts"`
	Positions []float64 `json:"positions"`
	Views     []string  `json:"views"`
	Warnings  []string  `json:"warnings"`
}

func Parse(b []byte) (Model, error) {
	m := Model{Warnings: []string{}}
	switch {
	case len(b) >= 84 && 84+50*int64(binary.LittleEndian.Uint32(b[80:])) == int64(len(b)):
		if (len(b)-84)/50 > maxFaces {
			return Model{}, invalid
		}
		for i := 84; i < len(b); i += 50 {
			if binary.LittleEndian.Uint16(b[i+48:]) != 0 {
				return Model{}, invalid
			}
			for j := 12; j < 48; j += 4 {
				m.Positions = append(m.Positions, float64(math.Float32frombits(binary.LittleEndian.Uint32(b[i+j:]))))
			}
		}
	case bytes.HasPrefix(b, []byte("PK")):
		if err := m.archive(b); err != nil {
			return Model{}, err
		}
	case bytes.HasPrefix(bytes.TrimSpace(b), []byte("solid")):
		if err := m.ascii(b); err != nil {
			return Model{}, err
		}
	default:
		return Model{}, invalid
	}
	if len(m.Parts) == 0 {
		m.Warnings = append(m.Warnings, "stl_assumed_mm")
		if err := m.finish(0, ""); err != nil {
			return Model{}, err
		}
	}
	m.preview()
	return m, nil
}

func (m *Model) ascii(b []byte) error {
	labels := []string{"facet normal", "outer loop", "vertex", "vertex", "vertex", "endloop", "endfacet"}
	step := 0
	end := false
	for line := range strings.SplitSeq(string(b), "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		if end || len(line) > 1024 {
			return invalid
		}
		if step == 0 && len(m.Positions) == 0 && strings.HasPrefix(line, "solid") {
			continue
		}
		if step == 0 && strings.HasPrefix(line, "endsolid") {
			end = true
			continue
		}
		if !strings.HasPrefix(line, labels[step]) {
			return invalid
		}
		if step >= 2 && step <= 4 {
			fields := strings.Fields(line)
			if len(fields) != 4 || fields[0] != "vertex" || len(m.Positions) >= maxFaces*9 {
				return invalid
			}
			for _, v := range fields[1:] {
				f, err := strconv.ParseFloat(v, 64)
				if err != nil {
					return invalid
				}
				m.Positions = append(m.Positions, f)
			}
		}
		step = (step + 1) % len(labels)
	}
	if !end {
		return invalid
	}
	return nil
}

func (m *Model) finish(start int, color string) error {
	v := m.Positions[start:]
	if len(v) == 0 || len(v)%9 != 0 || len(m.Positions) > maxFaces*9 {
		return invalid
	}
	p := Part{Start: start / 3, Count: len(v) / 3, Color: color}
	for axis := range 3 {
		lo, hi := v[axis], v[axis]
		for j := axis; j < len(v); j += 3 {
			if math.IsNaN(v[j]) || math.Abs(v[j]) > 1e6 {
				return invalid
			}
			lo = min(lo, v[j])
			hi = max(hi, v[j])
		}
		p.Size[axis] = hi - lo
		if p.Size[axis] <= 0 {
			return invalid
		}
	}
	m.Parts = append(m.Parts, p)
	return nil
}
