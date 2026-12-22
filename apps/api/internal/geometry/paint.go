package geometry

// Paint uses one byte per triangle. Zero selects the part's base spool.
type Paint struct {
	Spools []string `json:"spools"`
	Faces  []byte   `json:"faces"`
}
