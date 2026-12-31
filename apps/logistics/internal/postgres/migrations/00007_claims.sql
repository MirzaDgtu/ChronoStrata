ALTER TABLE shipments ADD COLUMN original_shipment_id text REFERENCES shipments(id),
 ADD COLUMN claim_id text, ADD COLUMN kind text NOT NULL DEFAULT 'outbound' CHECK(kind IN ('outbound','return','reprint')),
 ADD UNIQUE(original_shipment_id,claim_id,kind);
