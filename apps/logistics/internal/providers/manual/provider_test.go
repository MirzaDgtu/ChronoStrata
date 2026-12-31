package manual

import "testing"

func TestRejectUnverifiedManualDispatch(t *testing.T) {
	for _, row := range []Entry{{ID: "1", Track: "T", Rate: 1}, {ID: "1", Actor: "a", Rate: 1}, {ID: "1", Actor: "a", Track: "T", Rate: -1}} {
		if row.Valid() {
			t.Fatal("accepted incomplete entry")
		}
	}
}
