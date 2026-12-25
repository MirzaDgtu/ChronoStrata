package access

import (
	"fmt"
	"strings"
	"testing"
)

func TestModelColors(t *testing.T) {
	s, call := setup(t)
	owner := call("POST", "/guest/sessions", "", "owner", "", 201)["token"].(string)
	other := call("POST", "/guest/sessions", "", "other", "", 201)["token"].(string)
	var model, version, base, ink string
	err := s.db.QueryRow(t.Context(), `WITH f AS (INSERT INTO model_files(owner_id) SELECT principal_id FROM access_sessions WHERE token_hash=$1 RETURNING id),
 b AS (INSERT INTO spools(material,color,remaining_milligrams,price_per_kilogram) VALUES('PLA','red',1,1) RETURNING id),
 i AS (INSERT INTO spools(material,color,remaining_milligrams,price_per_kilogram) VALUES('PLA','blue',1,1) RETURNING id)
 INSERT INTO model_versions(model_file_id,version,state,storage_key,metadata)
 SELECT f.id,1,'ready','key','{"parts":[{"partId":"part","count":6}]}' FROM f
 RETURNING model_file_id,id,(SELECT id FROM b),(SELECT id FROM i)`, digest(owner)).Scan(&model, &version, &base, &ink)
	if err != nil {
		t.Fatal(err)
	}
	path := "/model-versions/" + version + "/colors"
	data := fmt.Sprintf(`{"parts":[{"partId":"part","spoolId":"%s","paint":{"spools":["%s"],"faces":"AAE="}}]}`, base, ink)
	call("PUT", path, other, "", data, 404)
	call("PUT", path, owner, "", strings.Replace(data, "AAE=", "AAI=", 1), 400)
	call("PUT", path, owner, "", data, 204)
	saved := call("GET", "/models/"+model, owner, "", "", 200)["printColors"].(map[string]any)
	part := saved["parts"].([]any)[0].(map[string]any)
	if part["spoolId"] != base || part["paint"].(map[string]any)["faces"] != "AAE=" {
		t.Fatal("lost paint")
	}
	summary := call("GET", "/models", owner, "", "", 200)["models"].([]any)[0].(map[string]any)["versions"].([]any)[0].(map[string]any)
	if len(summary["colors"].([]any)) != 2 || summary["printColors"] != nil {
		t.Fatal("expected palette without face data")
	}
}
