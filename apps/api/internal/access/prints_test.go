package access

import (
	"fmt"
	"strings"
	"testing"
)

func TestSavedPrints(t *testing.T) {
	s, call := setup(t)
	const path = "/customer/prints"
	const draft = `{"version":"demo","parts":[{"partId":"demo","spoolId":"c5a51ddd-681b-45cf-9431-c40c55f57700","quantity":2}],"excluded":[],"comment":"gear","layer":"0,20 мм"}`
	guest := call("POST", "/guest/sessions", "", "open", "", 201)["token"].(string)
	call("PUT", path+"/demo", guest, "", draft, 403)
	token := call("POST", "/customer/register", guest, "reg", `{"email":"buyer@example.org","password":"test-password"}`, 201)["token"].(string)
	withRecipient := strings.Replace(draft, "{", `{"answers":{"ФИО":"Иванов Иван"},`, 1)
	call("PUT", path+"/demo", token, "", withRecipient, 204)
	call("PUT", path+"/demo", token, "", draft, 204)
	call("PUT", path+"/demo", token, "", `{}`, 400)
	other := call("POST", "/guest/sessions", "", "other", "", 201)["token"].(string)
	other = call("POST", "/customer/register", other, "reg2", `{"email":"other@example.org","password":"test-password"}`, 201)["token"].(string)
	call("DELETE", path+"/demo", other, "", "", 204)
	if len(call("GET", path, other, "", "", 200)["items"].([]any)) != 0 {
		t.Fatal("shared drafts")
	}
	saved := call("GET", path, token, "", "", 200)["items"].([]any)
	if len(saved) != 1 || saved[0].(map[string]any)["comment"] != nil {
		t.Fatal(saved)
	}
	call("GET", path+"/demo", other, "", "", 404)
	item := call("GET", path+"/demo", token, "", "", 200)
	if item["comment"] != "gear" || item["answers"].(map[string]any)["ФИО"] != "Иванов Иван" {
		t.Fatal("draft was lost")
	}
	call("DELETE", path+"/demo", token, "", "", 204)
	if len(call("GET", path, token, "", "", 200)["items"].([]any)) != 0 {
		t.Fatal("not removed")
	}
	favorite := strings.ReplaceAll(strings.ReplaceAll(draft, "demo", "favorite"), "gear", "")
	favorite = strings.Replace(favorite, `"partId":"favorite"`, `"partId":"demo"`, 1)
	call("PUT", path+"/favorite", token, "", favorite, 204)
	call("GET", path+"/favorite", other, "", "", 404)
	call("DELETE", path+"/favorite", token, "", "", 204)
	const part = "c1cc64ba-ff5d-4e4b-b29b-df46f48447fc"
	var version string
	err := s.db.QueryRow(t.Context(), `WITH f AS (INSERT INTO model_files(owner_id)
 SELECT principal_id FROM access_sessions WHERE token_hash=$1 RETURNING id)
 INSERT INTO model_versions(model_file_id,version,state,storage_key,metadata)
 SELECT id,1,'ready','file',$2 FROM f RETURNING id`, digest(token), fmt.Sprintf(`{"parts":[{"partId":"%s","count":6}]}`, part)).Scan(&version)
	if err != nil {
		t.Fatal(err)
	}
	modelDraft := strings.Replace(strings.Replace(draft, "demo", version, 1), "demo", part, 1)
	call("PUT", path+"/"+version, other, "", modelDraft, 404)
	call("PUT", path+"/"+version, token, "", strings.Replace(modelDraft, part, version, 1), 400)
	call("PUT", path+"/"+version, token, "", modelDraft, 204)
}
