package access

import (
	"errors"
	"net/http"

	"github.com/MirzaDgtu/ChronoStrata/internal/geometry"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

type printPart struct {
	PartID   string          `json:"partId"`
	SpoolID  string          `json:"spoolId"`
	Quantity int             `json:"quantity"`
	Size     []float64       `json:"sizeMm,omitempty"`
	Paint    *geometry.Paint `json:"paint,omitempty"`
}

type savedPrint struct {
	Version  string            `json:"version"`
	Layer    string            `json:"layer"`
	Parts    []printPart       `json:"parts"`
	Excluded []string          `json:"excluded"`
	Comment  string            `json:"comment"`
	Answers  map[string]string `json:"answers,omitempty"`
}

func (p savedPrint) valid(slot string) bool {
	if p.Version != slot || p.Excluded == nil || len(p.Excluded) > 32 {
		return false
	}
	if len(p.Parts) == 0 || len(p.Parts) > 32 || len(p.Comment) > 16000 {
		return false
	}
	switch p.Layer {
	case "На усмотрение мастера", "0,12 мм", "0,16 мм", "0,20 мм", "0,24 мм", "0,28 мм":
	default:
		return false
	}
	seen := map[string]bool{}
	for _, part := range p.Parts {
		if seen[part.PartID] || part.Quantity < 1 || part.Quantity > 100 {
			return false
		}
		seen[part.PartID] = true
		if _, err := uuid.Parse(part.SpoolID); err != nil {
			return false
		}
		if len(part.Size) != 0 && len(part.Size) != 3 {
			return false
		}
		for _, mm := range part.Size {
			if mm < 0.001 || mm > 2000 {
				return false
			}
		}
		if slot == "demo" || slot == "favorite" {
			if len(p.Parts) != 1 || part.PartID != "demo" || part.Paint != nil {
				return false
			}
		} else if _, err := uuid.Parse(part.PartID); err != nil {
			return false
		}
	}
	for _, id := range p.Excluded {
		if !seen[id] {
			return false
		}
	}
	if slot == "favorite" {
		return len(p.Answers) == 0 && p.Comment == "" && len(p.Excluded) == 0
	}
	return true
}

func (s *Service) prints(w http.ResponseWriter, r *http.Request, a actor) int {
	ctx := r.Context()
	var account bool
	err := s.db.QueryRow(ctx, "SELECT EXISTS(SELECT FROM customer_accounts WHERE principal_id=$1)", a.id).Scan(&account)
	if err != nil {
		return 500
	}
	if !account {
		return 403
	}
	slot := chi.URLParam(r, "id")
	if r.Method == http.MethodGet && slot == "" {
		// Keep recipient data and large face maps out of the settings list.
		type summary struct {
			Version string `json:"version"`
			Layer   string `json:"layer"`
			SpoolID string `json:"spoolId"`
		}
		rows, err := s.db.Query(ctx, `SELECT slot,settings->>'layer',settings#>>'{parts,0,spoolId}'
 FROM saved_prints WHERE owner_id=$1 ORDER BY updated_at DESC`, a.id)
		if err != nil {
			return 500
		}
		defer rows.Close()
		items := []summary{}
		for rows.Next() {
			var item summary
			if rows.Scan(&item.Version, &item.Layer, &item.SpoolID) != nil {
				return 500
			}
			items = append(items, item)
		}
		if rows.Err() != nil {
			return 500
		}
		return send(w, 200, map[string]any{"items": items})
	}
	if slot != "demo" && slot != "favorite" {
		id, err := uuid.Parse(slot)
		if err != nil || id.String() != slot {
			return 400
		}
	}
	if r.Method == http.MethodGet {
		var p savedPrint
		err = s.db.QueryRow(ctx, "SELECT settings FROM saved_prints WHERE owner_id=$1 AND slot=$2", a.id, slot).Scan(&p)
		if errors.Is(err, pgx.ErrNoRows) {
			return 404
		}
		if err != nil {
			return 500
		}
		return send(w, 200, p)
	}
	if r.Method == http.MethodDelete {
		_, err = s.db.Exec(ctx, "DELETE FROM saved_prints WHERE owner_id=$1 AND slot=$2", a.id, slot)
	} else {
		var p savedPrint
		if !decodeLimit(r, &p, 750000) || !p.valid(slot) {
			return 400
		}
		if slot != "demo" && slot != "favorite" {
			var parts []geometry.Part
			err = s.db.QueryRow(ctx, `SELECT v.metadata->'parts' FROM model_versions v
 JOIN model_files f ON f.id=v.model_file_id WHERE v.id=$1 AND f.owner_id=$2
 AND v.state IN ('ready','awaiting_confirmation')`, slot, a.id).Scan(&parts)
			if errors.Is(err, pgx.ErrNoRows) {
				return 404
			}
			if err != nil {
				return 500
			}
			if len(parts) != len(p.Parts) {
				return 400
			}
			for i, part := range parts {
				if paint := p.Parts[i].Paint; paint != nil && !validFacePaint(paint, parts) {
					return 400
				}
				if part.ID != p.Parts[i].PartID {
					return 400
				}
			}
		}
		// Editing print parameters alone preserves an explicitly saved recipient.
		_, err = s.db.Exec(ctx, `INSERT INTO saved_prints(owner_id,slot,settings) VALUES($1,$2,$3)
 ON CONFLICT(owner_id,slot) DO UPDATE SET settings=
 CASE WHEN excluded.settings ? 'answers' THEN excluded.settings
 ELSE saved_prints.settings || excluded.settings END, updated_at=now()`, a.id, slot, p)
	}
	if err != nil {
		return 500
	}
	w.WriteHeader(204)
	return 0
}
