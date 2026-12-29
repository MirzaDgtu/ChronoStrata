package access

import (
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

type versionSummary struct {
	Warnings  json.RawMessage `json:"warnings,omitempty"`
	Colors    json.RawMessage `json:"colors,omitempty"`
	ID        string          `json:"id"`
	Version   int             `json:"version"`
	State     string          `json:"state"`
	FileName  string          `json:"fileName,omitempty"`
	CreatedAt time.Time       `json:"createdAt"`
	SizeBytes int64           `json:"sizeBytes"`
	Parts     json.RawMessage `json:"parts,omitempty"`
	Views     json.RawMessage `json:"views,omitempty"`
}

type libraryModel struct {
	ID       string           `json:"id"`
	Versions []versionSummary `json:"versions"`
}

func uploadName(header string) (string, bool) {
	name, err := url.PathUnescape(header)
	if err != nil || !utf8.ValidString(name) || len(name) > 1024 || strings.ContainsAny(name, `/\`) || strings.IndexFunc(name, unicode.IsControl) >= 0 {
		return "", false
	}
	return strings.TrimSpace(name), true
}

func (s *Service) library(w http.ResponseWriter, r *http.Request, a actor) int {
	// Fetch projections only. The full vertex buffers stay behind GET /models/{id}.
	rows, err := s.db.Query(r.Context(), `SELECT f.id,v.id,v.version,v.state,v.file_name,v.created_at,
 coalesce(v.size_bytes,0),nullif(v.metadata->'warnings','null'::jsonb),nullif(v.metadata->'parts','null'::jsonb),nullif(v.metadata->'views','null'::jsonb),coalesce(v.print_colors->'colors',CASE WHEN v.metadata ? 'faceColors' THEN jsonb_build_array(v.metadata->'parts'->0->>'color') || (v.metadata->'faceColors') END)
 FROM model_files f JOIN model_versions v ON v.model_file_id=f.id
 WHERE f.owner_id=$1 ORDER BY f.created_at DESC,f.id,v.version DESC`, a.id)
	if err != nil {
		return 500
	}
	defer rows.Close()
	models := []libraryModel{}
	for rows.Next() {
		var id string
		var v versionSummary
		if err := rows.Scan(&id, &v.ID, &v.Version, &v.State, &v.FileName, &v.CreatedAt, &v.SizeBytes, &v.Warnings, &v.Parts, &v.Views, &v.Colors); err != nil {
			return 500
		}
		if len(models) == 0 || models[len(models)-1].ID != id {
			models = append(models, libraryModel{ID: id})
		}
		m := &models[len(models)-1]
		m.Versions = append(m.Versions, v)
	}
	if rows.Err() != nil {
		return 500
	}
	return send(w, 200, map[string]any{"models": models})
}
