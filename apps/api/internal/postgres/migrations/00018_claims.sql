-- +goose Up
ALTER TABLE order_shipments ADD COLUMN original_shipment_id uuid REFERENCES order_shipments(shipment_id),
 ADD COLUMN claim_id uuid, ADD COLUMN kind text NOT NULL DEFAULT 'outbound' CHECK(kind IN ('outbound','return','reprint')),
 ADD UNIQUE(original_shipment_id,claim_id,kind);
