package access

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestUploadName(t *testing.T) {
	if got, ok := uploadName("%D0%94%20%2B%201.stl"); !ok || got != "Д + 1.stl" {
		t.Fatal("expected UTF-8 name")
	}
	for _, in := range []string{"x%0A.stl", "..%2Fa.stl", "a%5Cb.stl", "%ff", "%"} {
		if _, ok := uploadName(in); ok {
			t.Errorf("unexpected valid name %q", in)
		}
	}
}

func TestLibraryListsOnlyOwnedVersionsWithoutMesh(t *testing.T) {
	s, call := setup(t)
	owner := call("POST", "/guest/sessions", "", "guest", "", 201)["token"].(string)
	other := call("POST", "/guest/sessions", "", "other", "", 201)["token"].(string)
	call("GET", "/models", "", "", "", 401)
	_, err := s.db.Exec(t.Context(), `WITH f AS (INSERT INTO model_files(owner_id)
 SELECT principal_id FROM access_sessions WHERE token_hash=$1 RETURNING id)
 INSERT INTO model_versions(model_file_id,version,state,storage_key,metadata)
 SELECT f.id,n,'ready','private-key','{"warnings":["3mf_preview_only"],"views":["top","front"],"parts":[{"sizeMm":[8,3,5]}],"positions":[1,2,3]}' FROM f CROSS JOIN generate_series(1,2) n`, digest(owner))
	if err != nil {
		t.Fatal(err)
	}
	if len(call("GET", "/models", other, "", "", 200)["models"].([]any)) != 0 {
		t.Fatal("another owner can see the library")
	}
	result := call("GET", "/models", owner, "", "", 200)
	data, _ := json.Marshal(result)
	if !strings.Contains(string(data), `"warnings":["3mf_preview_only"]`) {
		t.Fatal("library must identify preview-only models")
	}
	if strings.Contains(string(data), "private-key") || strings.Contains(string(data), "positions") {
		t.Fatal("library must omit source and mesh")
	}
	models := result["models"].([]any)
	if len(models) != 1 {
		t.Fatal("expected one model")
	}
	versions := models[0].(map[string]any)["versions"].([]any)
	if len(versions) != 2 || versions[0].(map[string]any)["version"] != float64(2) {
		t.Fatal("versions must be newest first")
	}
}
