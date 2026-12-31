// Package transport signs and delivers local pilot events. It never opens a database.
package transport

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"errors"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"github.com/twmb/franz-go/pkg/kgo"
	"google.golang.org/protobuf/proto"
	"strings"
	"time"
)

const Orders = "chronostrata.orders.events.v1"
const Logistics = "chronostrata.logistics.events.v1"

type Broker struct {
	client *kgo.Client
	secret string
}

func New(seeds, topic, group, secret string) (*Broker, error) {
	if len(secret) < 32 || seeds == "" {
		return nil, errors.New("missing broker configuration")
	}
	c, err := kgo.NewClient(kgo.SeedBrokers(strings.Split(seeds, ",")...), kgo.ConsumerGroup(group), kgo.ConsumeTopics(topic), kgo.DisableAutoCommit(), kgo.AllowAutoTopicCreation(), kgo.RecordDeliveryTimeout(15*time.Second))
	if err != nil {
		return nil, err
	}
	return &Broker{c, secret}, nil
}
func (b *Broker) Close() { b.client.Close() }
func (b *Broker) sign(topic string, data []byte) []byte {
	mac := hmac.New(sha256.New, []byte(b.secret))
	mac.Write([]byte(topic))
	mac.Write(data)
	return mac.Sum(nil)
}
func (b *Broker) Publish(ctx context.Context, topic, key string, data []byte) error {
	record := &kgo.Record{Topic: topic, Key: []byte(key), Value: data, Headers: []kgo.RecordHeader{{Key: "signature", Value: b.sign(topic, data)}}}
	return b.client.ProduceSync(ctx, record).FirstErr()
}

// Consume returns on failure so the caller can rejoin at the last committed offset.
func (b *Broker) Consume(ctx context.Context, apply func(context.Context, *v1.Event) error) error {
	for {
		f := b.client.PollRecords(ctx, 1)
		if err := f.Err(); err != nil {
			return err
		}
		for _, r := range f.Records() {
			var e v1.Event
			if len(r.Headers) != 1 || !hmac.Equal(r.Headers[0].Value, b.sign(r.Topic, r.Value)) || proto.Unmarshal(r.Value, &e) != nil || e.OrderId != string(r.Key) {
				return errors.New("invalid event envelope")
			}
			if err := apply(ctx, &e); err != nil {
				return err
			}
			if err := b.client.CommitRecords(ctx, r); err != nil {
				return err
			}
		}
	}
}
