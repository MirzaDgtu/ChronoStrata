package access

import (
	"bytes"
	"encoding/binary"
	"errors"
	"math"
	"net/http"
	"os"

	"github.com/MirzaDgtu/ChronoStrata/internal/geometry"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Export only the paid mesh, never embedded user profiles, macros or toolpaths.
func (s *Service) exportPart(w http.ResponseWriter, r *http.Request, a actor) int {
	if os.Getenv("PILOT_MODE") != "test" {
		return 503
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		return 400
	}
	part := r.URL.Query().Get("partId")
	var m geometry.Model
	var colors map[string]string
	var item struct {
		Spool string          `json:"spoolId"`
		Paint *geometry.Paint `json:"paint"`
		Size  []float64       `json:"sizeMm"`
	}
	err = s.db.QueryRow(r.Context(), `SELECT v.metadata,i.requirements,q.output_snapshot->'colors' FROM orders o JOIN quotes q ON q.id=o.quote_id
 JOIN model_versions v ON v.id=q.model_version_id JOIN quote_items i ON i.quote_id=q.id
 JOIN payments p ON p.order_id=o.id WHERE o.id=$1 AND i.part_key=$2 AND p.state='succeeded'
 AND o.state IN ('queued','in_production','quality_control')`, id.String(), part).Scan(&m, &item, &colors)
	if errors.Is(err, pgx.ErrNoRows) {
		return 404
	}
	if err != nil {
		return 500
	}
	if m.UnpackPositions() != nil {
		return 500
	}
	for _, p := range m.Parts {
		if p.ID != part {
			continue
		}
		if p.Start < 0 || p.Count <= 0 || p.Count%3 != 0 || p.Start > len(m.Positions)/3-p.Count {
			return 500
		}
		if item.Size != nil {
			vertices := m.Positions[p.Start*3 : (p.Start+p.Count)*3]
			if !resizePart(vertices, p.Size, item.Size) {
				return 500
			}
		}
		if r.URL.Query().Get("format") == "3mf" {
			labels := []string{colors[item.Spool]}
			var faces []byte
			if item.Paint != nil {
				faces = item.Paint.Faces
				if len(faces) != p.Count/3 {
					return 500
				}
				for _, id := range item.Paint.Spools {
					labels = append(labels, colors[id])
				}
			}
			data, err := colorModel(m.Positions[p.Start*3:(p.Start+p.Count)*3], faces, labels)
			if err != nil {
				return 500
			}
			if _, err = s.db.Exec(r.Context(), "INSERT INTO pilot_audit(actor_id,operation,resource_id,reason) VALUES($1,'export_part',$2,$3)", a.id, id.String(), "3mf:"+part); err != nil {
				return 500
			}
			w.Header().Set("Content-Type", "model/3mf")
			w.Header().Set("Content-Disposition", "attachment; filename=part.3mf")
			_, _ = w.Write(data)
			return 0
		}
		buf := bytes.NewBuffer(make([]byte, 80))
		_ = binary.Write(buf, binary.LittleEndian, uint32(p.Count/3))
		for i := p.Start * 3; i < (p.Start+p.Count)*3; i += 9 {
			var face [50]byte
			for j, x := range m.Positions[i : i+9] {
				binary.LittleEndian.PutUint32(face[12+j*4:], math.Float32bits(float32(x)))
			}
			buf.Write(face[:])
		}
		_, err = s.db.Exec(r.Context(), "INSERT INTO pilot_audit(actor_id,operation,resource_id,reason) VALUES($1,'export_part',$2,$3)", a.id, id.String(), part)
		if err != nil {
			return 500
		}
		w.Header().Set("Content-Type", "model/stl")
		w.Header().Set("Content-Disposition", "attachment; filename=part.stl")
		_, _ = w.Write(buf.Bytes())
		return 0
	}
	return 404
}

// Use a local origin so a large offset does not erase small features in float32 STL.
func resizePart(vertices []float64, original [3]float64, target []float64) bool {
	if len(target) != 3 {
		return false
	}
	for axis, mm := range target {
		if !(mm >= 0.001 && mm <= 2000 && original[axis] > 0) {
			return false
		}
		low := vertices[axis]
		for i := axis; i < len(vertices); i += 3 {
			low = min(low, vertices[i])
		}
		for i := axis; i < len(vertices); i += 3 {
			vertices[i] = (vertices[i] - low) / original[axis] * mm
		}
	}
	return true
}
