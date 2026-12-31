package logistics

import (
	"context"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"net"
	"strings"
	"testing"
	"time"
)

type stalled struct {
	v1.UnimplementedLogisticsServer
}

func (stalled) Quote(ctx context.Context, _ *v1.QuoteRequest) (*v1.QuoteResponse, error) {
	<-ctx.Done()
	return nil, ctx.Err()
}
func TestQuoteDeadline(t *testing.T) {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	s := grpc.NewServer()
	v1.RegisterLogisticsServer(s, stalled{})
	defer s.Stop()
	go s.Serve(l)
	c, err := Dial(l.Addr().String(), strings.Repeat("x", 32))
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 150*time.Millisecond)
	defer cancel()
	_, err = v1.NewLogisticsClient(c).Quote(ctx, &v1.QuoteRequest{})
	if status.Code(err) != codes.DeadlineExceeded {
		t.Fatal(err)
	}
}
