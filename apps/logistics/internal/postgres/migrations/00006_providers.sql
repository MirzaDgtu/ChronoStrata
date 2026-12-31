CREATE TABLE dispatch_attempts(
 shipment_id text PRIMARY KEY,
 reference text UNIQUE NOT NULL,
 state text NOT NULL CHECK(state IN ('reconciliation_required','operator_review','manual','rejected','accepted','delivered')),
 external_id text UNIQUE,
 attempted_at timestamptz NOT NULL DEFAULT now(),
 next_check timestamptz NOT NULL DEFAULT now()+interval '30 seconds'
);
CREATE TABLE shipment_labels(
 shipment_id text PRIMARY KEY REFERENCES dispatch_attempts(shipment_id),
 label text NOT NULL
);
CREATE TABLE sandbox_receipts(
 reference text PRIMARY KEY,
 external_id text NOT NULL,
 state text NOT NULL DEFAULT 'accepted',
 calls integer NOT NULL DEFAULT 1
);
CREATE TABLE provider_events(
 shipment_id text REFERENCES dispatch_attempts(shipment_id),
 event_id text,
 PRIMARY KEY(shipment_id,event_id)
);
CREATE TABLE manual_dispatch(
 shipment_id text PRIMARY KEY REFERENCES shipments(id),
 actor text NOT NULL CHECK(btrim(actor)<>''),
 tracking text NOT NULL CHECK(btrim(tracking)<>''),
 verified_rate bigint NOT NULL CHECK(verified_rate>=0)
);
ALTER TABLE shipments DROP CONSTRAINT shipments_state_check,
 ADD CHECK(state IN ('ready_for_pickup','ready_for_courier','dispatch_pending','delivered'));
INSERT INTO rate_profiles SELECT origin_id,'sandbox','external-test-1',config,true FROM rate_profiles WHERE method='courier';
