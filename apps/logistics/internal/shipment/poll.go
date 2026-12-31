package shipment

import (
	"context"
	"errors"
	"github.com/MirzaDgtu/ChronoStrata/apps/logistics/internal/logisticsbus"
	"github.com/MirzaDgtu/ChronoStrata/apps/logistics/internal/providers"
	"github.com/MirzaDgtu/ChronoStrata/apps/logistics/internal/providers/sandbox"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
	"log/slog"
	"os"
	"time"
)

func Poll(ctx context.Context, db *pgxpool.Pool) {
	secret := os.Getenv("DISPATCH_CONTACTS_TOKEN")
	conn, err := grpc.NewClient("passthrough:///"+os.Getenv("DISPATCH_CONTACTS_TARGET"), grpc.WithTransportCredentials(insecure.NewCredentials()))
	if err != nil || len(secret) < 32 {
		slog.Error("sandbox contacts unavailable")
		if conn != nil {
			conn.Close()
		}
		return
	}
	defer conn.Close()
	contacts := v1.NewDispatchContactsClient(conn)
	provider := &sandbox.Provider{DB: db}
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if os.Getenv("DISPATCH_PAUSED") != "0" {
				continue
			}
			c, cancel := context.WithTimeout(ctx, 3*time.Second)
			c = metadata.AppendToOutgoingContext(c, "authorization", "Bearer "+secret)
			_, probeErr := contacts.GetDispatchDetails(c, &v1.DetailsRequest{ShipmentId: "00000000-0000-0000-0000-000000000000"})
			if status.Code(probeErr) == codes.NotFound {
				if _, err := db.Exec(c, "insert into channel_health values('sandbox',now()) on conflict(channel) do update set checked_at=now()"); err != nil {
					slog.Warn("channel heartbeat failed")
				}
			}
			err := pollOne(c, db, provider, contacts)
			cancel()
			if err != nil && !errors.Is(err, pgx.ErrNoRows) {
				slog.Warn("sandbox dispatch pending")
			}
		}
	}
}
func pollOne(ctx context.Context, db *pgxpool.Pool, p providers.Automatic, contacts v1.DispatchContactsClient) error {
	var id, state string
	err := db.QueryRow(ctx, `select s.id,coalesce(a.state,'') from shipments s left join dispatch_attempts a on s.id=a.shipment_id
 where s.state='dispatch_pending' and ((a.shipment_id is null and s.next_contact<=now()) or (a.next_check<=now() and a.state in ('accepted','reconciliation_required','delivered')))
 order by coalesce(a.next_check,s.next_contact),s.id limit 1`).Scan(&id, &state)
	if err != nil {
		return err
	}
	if state == "" || state == "reconciliation_required" {
		req := providers.Dispatch{ShipmentID: id, Reference: id}
		if state == "" {
			if _, err := db.Exec(ctx, "update shipments set next_contact=now()+interval '15 seconds' where id=$1", id); err != nil {
				return err
			}
			d, err := contacts.GetDispatchDetails(ctx, &v1.DetailsRequest{ShipmentId: id})
			if err != nil {
				return err
			}
			req.Address = d.Address
			req.Recipient = d.Recipient
		}
		return Dispatch(ctx, db, p, req)
	}
	if state == "accepted" {
		if _, err := db.Exec(ctx, "update dispatch_attempts set next_check=now()+interval '30 seconds' where shipment_id=$1", id); err != nil {
			return err
		}
		receipt, err := p.Lookup(ctx, id)
		if err != nil || receipt.State != "delivered" {
			return err
		}
		if err := Webhook(ctx, db, id, "poll:"+receipt.ExternalID, "delivered"); err != nil {
			return err
		}
	}
	return pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		var order, plan string
		err := tx.QueryRow(ctx, "update shipments set state='delivered',revision=revision+1,delivered_at=now() where id=$1 and state='dispatch_pending' returning order_id,plan_id", id).Scan(&order, &plan)
		if err != nil {
			return err
		}
		return logisticsbus.Enqueue(ctx, tx, &v1.Event{AggregateId: id, OrderId: order, Revision: 2, Payload: &v1.Event_ShipmentDelivered{ShipmentDelivered: &v1.ShipmentStatus{PlanId: plan, ShipmentId: id, State: "delivered"}}})
	})
}
