package providers

import (
	"context"
	"errors"
)

type Dispatch struct{ ShipmentID, Reference, Recipient, Address string }
type Receipt struct{ ExternalID, Label, State string }

var Rejected = errors.New("dispatch rejected")

type Calculator interface {
	Rate(context.Context, Dispatch) (int64, error)
}
type Points interface {
	Points(context.Context, string) ([]string, error)
}
type Creator interface {
	Create(context.Context, Dispatch) (Receipt, error)
}
type Lookup interface {
	Lookup(context.Context, string) (Receipt, error)
}
type Automatic interface {
	Creator
	Lookup
}
type Labels interface {
	Label(context.Context, string) ([]byte, error)
}
type Canceller interface {
	Cancel(context.Context, string) error
}
type Tracker interface {
	Track(context.Context, string) (string, error)
}
type Returns interface {
	Return(context.Context, Dispatch) (Receipt, error)
}
