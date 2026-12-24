package access

import (
	"strings"
	"testing"
)

func TestMaterialCatalog(t *testing.T) {
	t.Setenv("PILOT_MODE", "test")
	service, call := setup(t)
	guest := call("POST", "/guest/sessions", "", "guest", "", 201)["token"].(string)
	admin := call("POST", "/operator/sessions", "", "admin", `{"email":"admin@example.org","password":"unique-test-credential"}`, 201)["token"].(string)
	const path = "/operator/materials"
	const body = `{"name":"PA","description":"Nylon","properties":"Tough","advantages":"Durable","limitations":"Absorbs moisture","applications":"Gears"}`
	const spool = `{"material":"PA","color":"red","milligrams":5000}`
	call("POST", path, guest, "guest", body, 403)
	call("POST", "/operator/spools", admin, "unknown", spool, 422)
	call("POST", path, admin, "blank", strings.Replace(body, "Tough", " ", 1), 422)
	id := call("POST", path, admin, "new", body, 201)["id"].(string)
	call("POST", path, admin, "duplicate", body, 409)
	call("POST", "/operator/spools", admin, "known", spool, 201)
	printer := call("POST", "/operator/printers", admin, "printer",
		`{"name":"Pilot","x":100,"y":100,"z":100,"nozzle":0.4}`, 201)["id"].(string)
	profile := `{"name":"Nylon","material":"PA","nozzle":0.4,"printerId":"` + printer + `"}`
	call("POST", "/operator/profiles", admin, "profile", profile, 201)
	call("POST", path+"/"+id, admin, "edit", strings.Replace(body, "Gears", "Bushings", 1), 200)
	for _, data := range []map[string]any{call("GET", path, admin, "", "", 200), call("GET", "/catalog", guest, "", "", 200)} {
		found := false
		for _, entry := range data["materials"].([]any) {
			m := entry.(map[string]any)
			if m["id"] == id && m["applications"] == "Bushings" {
				found = true
			}
		}
		if !found {
			t.Error("missing updated material")
		}
	}
	call("POST", path+"/"+id, admin, "rename", strings.Replace(body, "PA", "PA6", 1), 200)
	var linked bool
	err := service.db.QueryRow(t.Context(), `SELECT EXISTS (
		SELECT 1 FROM spools JOIN print_profiles USING (material) WHERE material='PA6'
	)`).Scan(&linked)
	if err != nil || !linked {
		t.Fatalf("renamed material missing from stock or profiles: %v", err)
	}
}
