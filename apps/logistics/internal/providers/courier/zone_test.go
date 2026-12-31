package courier

import (
	"testing"
	"time"
)

func TestCourierZone(t *testing.T) {
	z := Zone{Prefix: "test/", Exclude: []string{"test/closed"}, Start: 10, End: 17, Weekdays: []time.Weekday{time.Monday}}
	friday := time.Date(2026, 12, 25, 16, 0, 0, 0, time.UTC)
	if _, _, ok := z.Window("test/closed", friday); ok {
		t.Fatal("excluded")
	}
	if _, _, ok := z.Window("test2/1", friday); ok {
		t.Fatal("outside")
	}
	from, to, ok := z.Window("test/1", friday)
	if !ok || from.Weekday() != time.Monday || from.Hour() != 7 || to.Hour() != 14 || !from.After(friday) {
		t.Fatal(from, to)
	}
}
