package access

import (
	"errors"
	"net/http"

	"github.com/MirzaDgtu/ChronoStrata/internal/geometry"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

type partColor struct {
	PartID  string          `json:"partId"`
	SpoolID string          `json:"spoolId"`
	Paint   *geometry.Paint `json:"paint,omitempty"`
}

func validFacePaint(paint *geometry.Paint, parts []geometry.Part) bool {
	if len(parts) != 1 || len(paint.Spools) < 1 || len(paint.Spools) > 3 || len(paint.Faces) != parts[0].Count/3 {
		return false
	}
	used := map[int]bool{}
	for _, slot := range paint.Faces {
		if int(slot) > len(paint.Spools) {
			return false
		}
		if slot > 0 {
			used[int(slot)] = true
		}
	}
	if len(used) != len(paint.Spools) {
		return false
	}

	return true
}

func (s *Service) saveColors(w http.ResponseWriter, r *http.Request, a actor) int {
	var in struct {
		Parts []partColor `json:"parts"`
	}
	version, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil || !decodeLimit(r, &in, 700000) || len(in.Parts) == 0 || len(in.Parts) > 32 {
		return 400
	}
	ctx := r.Context()
	var parts []geometry.Part
	err = s.db.QueryRow(ctx, `SELECT v.metadata->'parts' FROM model_versions v JOIN model_files f ON f.id=v.model_file_id
 WHERE v.id=$1 AND f.owner_id=$2 AND v.state IN ('ready','awaiting_confirmation')`, version, a.id).Scan(&parts)
	if errors.Is(err, pgx.ErrNoRows) {
		return 404
	}
	if err != nil {
		return 500
	}
	if len(parts) != len(in.Parts) {
		return 400
	}
	var ids []string
	for i, p := range in.Parts {
		if parts[i].ID != p.PartID {
			return 400
		}
		ids = append(ids, p.SpoolID)
		if paint := p.Paint; paint != nil {
			if !validFacePaint(paint, parts) {
				return 400
			}
			ids = append(ids, paint.Spools...)
		}
	}
	unique := map[string]bool{}
	colors := []string{}
	material := ""
	for _, id := range ids {
		if unique[id] {
			if len(parts) == 1 {
				return 400
			}
			continue
		}
		unique[id] = true
		parsed, err := uuid.Parse(id)
		if err != nil || parsed.String() != id {
			return 400
		}
		var mat, color string
		err = s.db.QueryRow(ctx, "SELECT material,color FROM spools WHERE id=$1 AND active", parsed).Scan(&mat, &color)
		if errors.Is(err, pgx.ErrNoRows) {
			return 400
		}
		if err != nil {
			return 500
		}
		if material != "" && mat != material {
			return 400
		}
		material = mat
		colors = append(colors, color)
	}
	// Never modify source geometry or a previously submitted quote.
	tag, err := s.db.Exec(ctx, `UPDATE model_versions v SET print_colors=$3
 FROM model_files f WHERE f.id=v.model_file_id AND v.id=$1 AND f.owner_id=$2`, version, a.id, map[string]any{"parts": in.Parts, "colors": colors})
	if err != nil {
		return 500
	}
	if tag.RowsAffected() != 1 {
		return 404
	}
	w.WriteHeader(204)
	return 0
}
