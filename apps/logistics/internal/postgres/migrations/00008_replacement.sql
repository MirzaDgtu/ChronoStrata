ALTER TABLE shipments DROP CONSTRAINT shipments_state_check,
 DROP CONSTRAINT shipments_kind_check,
 ADD CHECK(state IN ('ready_for_pickup','ready_for_courier','dispatch_pending','delivered','cancelled')),
 ADD CHECK(kind IN ('outbound','replacement','reprint','return')),
 ADD COLUMN next_contact timestamptz NOT NULL DEFAULT now();
CREATE TABLE channel_health(channel text PRIMARY KEY,checked_at timestamptz NOT NULL);
