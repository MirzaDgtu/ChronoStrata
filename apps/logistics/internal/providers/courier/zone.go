package courier

import (
	"slices"
	"strings"
	"time"
	_ "time/tzdata"
)

type Zone struct {
	Prefix     string
	Exclude    []string
	Start, End int
	Weekdays   []time.Weekday
}

func (z Zone) Window(address string, ready time.Time) (time.Time, time.Time, bool) {
	loc, err := time.LoadLocation("Europe/Moscow")
	if err != nil || z.Prefix == "" || !strings.HasPrefix(address, z.Prefix) || strings.TrimSpace(strings.TrimPrefix(address, z.Prefix)) == "" || slices.Contains(z.Exclude, address) || z.Start < 0 || z.End > 24 || z.Start >= z.End {
		return time.Time{}, time.Time{}, false
	}
	t := ready.In(loc)
	for range 8 {
		from := time.Date(t.Year(), t.Month(), t.Day(), z.Start, 0, 0, 0, loc)
		if slices.Contains(z.Weekdays, t.Weekday()) && !from.Before(ready) {
			return from.UTC(), from.Add(time.Duration(z.End-z.Start) * time.Hour).UTC(), true
		}
		t = t.AddDate(0, 0, 1)
	}
	return time.Time{}, time.Time{}, false
}
