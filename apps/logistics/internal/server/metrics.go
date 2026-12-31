package server

import (
	"context"
	"fmt"
	"github.com/MirzaDgtu/ChronoStrata/apps/logistics/internal/logisticsbus"
	"github.com/MirzaDgtu/ChronoStrata/apps/logistics/internal/quote"
	"github.com/jackc/pgx/v5/pgxpool"
	"net/http"
	"time"
)

func metrics(age, delay int64, failures uint64, review int64) string {
	return fmt.Sprintf(`logistics_outbox_oldest_seconds %d
logistics_consumer_delay_seconds %d
logistics_rate_errors_total %d
logistics_manual_review %d
`, age, delay, failures, review)
}
func report(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), time.Second)
		defer cancel()
		var age, review, retryDelay int64
		err := db.QueryRow(ctx, `select coalesce(extract(epoch from now()-min(created_at))::bigint,0),
 (select coalesce(extract(epoch from now()-min(pending_since))::bigint,0) from consumer_lag),
 (select count(*) from dispatch_attempts where state in ('operator_review','reconciliation_required'))
 from logistics_outbox where published_at is null`).Scan(&age, &retryDelay, &review)
		if err != nil {
			http.Error(w, "metrics unavailable", 503)
			return
		}
		w.Header().Set("Content-Type", "text/plain; version=0.0.4")
		fmt.Fprint(w, metrics(age, max(retryDelay, logisticsbus.ConsumerDelay.Load()), quote.RateErrors.Load(), review))
	}
}
