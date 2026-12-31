// Package sandbox simulates a carrier ledger locally, separate from the dispatch transaction.
package sandbox

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"github.com/MirzaDgtu/ChronoStrata/apps/logistics/internal/providers"
	"github.com/jackc/pgx/v5/pgxpool"
)

func Verify(secret, message string, signature []byte) bool {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(message))
	return len(secret) >= 32 && hmac.Equal(signature, mac.Sum(nil))
}

type Provider struct {
	DB                                   *pgxpool.Pool
	LoseReply, LookupUnavailable, Reject bool
}

func (p *Provider) Create(ctx context.Context, r providers.Dispatch) (providers.Receipt, error) {
	if p.Reject {
		return providers.Receipt{}, providers.Rejected
	}
	_, err := p.DB.Exec(ctx, `insert into sandbox_receipts(reference,external_id) values($1,$2)
 on conflict(reference) do update set calls=sandbox_receipts.calls+1`, r.Reference, "TEST-"+rand.Text())
	if err != nil {
		return providers.Receipt{}, err
	}
	if p.LoseReply {
		return providers.Receipt{}, context.DeadlineExceeded
	}
	return p.Lookup(ctx, r.Reference)
}
func (p *Provider) Lookup(ctx context.Context, ref string) (providers.Receipt, error) {
	if p.LookupUnavailable {
		return providers.Receipt{}, context.DeadlineExceeded
	}
	var out providers.Receipt
	err := p.DB.QueryRow(ctx, "select external_id,state from sandbox_receipts where reference=$1", ref).Scan(&out.ExternalID, &out.State)
	out.Label = "SANDBOX " + out.ExternalID
	return out, err
}
