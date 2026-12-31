package providers

type Mode string

const (
	Disabled   Mode = "disabled"
	Sandbox    Mode = "sandbox"
	Manual     Mode = "manual"
	Production Mode = "production"
)

type Channel struct {
	ID, CarrierID string
	Mode          Mode
	Adapter       any
	Access        Access
}
type Registry map[string]Channel

func (r Registry) Available(id string) (Channel, bool) {
	c, ok := r[id]
	if !ok || c.ID != id || id == "" || c.CarrierID == "" || c.Adapter == nil {
		return Channel{}, false
	}
	switch c.Mode {
	case Production:
		return c, Eligible(c, c.Access)
	case Sandbox, Manual:
		return c, true
	default:
		return Channel{}, false // no verified production adapters
	}
}
