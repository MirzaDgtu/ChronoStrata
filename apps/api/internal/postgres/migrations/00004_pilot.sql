-- +goose Up
CREATE TABLE print_profiles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    printer_id uuid NOT NULL REFERENCES printers(id),
    name text NOT NULL,
    material text NOT NULL,
    nozzle numeric(5,2) NOT NULL CHECK (nozzle>0),
    UNIQUE (printer_id,name)
);
ALTER TABLE orders ADD COLUMN recipient text, ADD COLUMN address text, ADD COLUMN promised_at timestamptz;
ALTER TABLE production_jobs ADD COLUMN bed_number integer, ADD UNIQUE(order_id,bed_number);
CREATE UNIQUE INDEX one_shipment ON shipments(order_id) WHERE state <> 'cancelled';
CREATE UNIQUE INDEX one_open_attempt ON print_attempts(job_id) WHERE state='running';
CREATE UNIQUE INDEX one_print_per_machine ON production_jobs(printer_id) WHERE state='printing';
CREATE UNIQUE INDEX one_active_reservation ON reservations(quote_id) WHERE state='active';
CREATE TABLE sandbox_charges (
    payment_id uuid PRIMARY KEY REFERENCES payments(id),
    order_id uuid NOT NULL UNIQUE REFERENCES orders(id),
    amount bigint NOT NULL,
    currency text NOT NULL,
    paid boolean NOT NULL DEFAULT false,
    refunded bigint NOT NULL DEFAULT 0 CHECK (refunded BETWEEN 0 AND amount)
);
CREATE TABLE sandbox_events (
    event_id text PRIMARY KEY,
    payment_id uuid NOT NULL REFERENCES payments(id)
);
CREATE TABLE pilot_audit (
    id bigserial PRIMARY KEY,
    actor_id uuid REFERENCES principals(id),
    operation text NOT NULL,
    resource_id uuid,
    reason text,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE local_mail (
    message_id uuid PRIMARY KEY REFERENCES messages(id),
    content jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
-- +goose StatementBegin
CREATE FUNCTION record_pilot_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP='INSERT' OR NEW.state<>OLD.state THEN
        INSERT INTO state_events(entity_kind,entity_id,from_state,to_state,actor,reason)
        VALUES (TG_ARGV[0],NEW.id,coalesce(OLD.state,''),NEW.state,
            coalesce(nullif(current_setting('pilot.actor',true),''),'system'),
            nullif(current_setting('pilot.reason',true),''));
    END IF;
    RETURN NEW;
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER audit_state AFTER INSERT OR UPDATE OF state ON orders FOR EACH ROW EXECUTE FUNCTION record_pilot_state('order');
CREATE TRIGGER audit_state AFTER INSERT OR UPDATE OF state ON payments FOR EACH ROW EXECUTE FUNCTION record_pilot_state('payment');
CREATE TRIGGER audit_state AFTER INSERT OR UPDATE OF state ON refunds FOR EACH ROW EXECUTE FUNCTION record_pilot_state('refund');
CREATE TRIGGER audit_state AFTER INSERT OR UPDATE OF state ON quotes FOR EACH ROW EXECUTE FUNCTION record_pilot_state('quote');
CREATE TRIGGER audit_state AFTER INSERT OR UPDATE OF state ON model_versions FOR EACH ROW EXECUTE FUNCTION record_pilot_state('model');
CREATE TRIGGER audit_state AFTER INSERT OR UPDATE OF state ON reservations FOR EACH ROW EXECUTE FUNCTION record_pilot_state('reservation');
CREATE TRIGGER audit_state AFTER INSERT OR UPDATE OF state ON production_jobs FOR EACH ROW EXECUTE FUNCTION record_pilot_state('job');
CREATE TRIGGER audit_state AFTER INSERT OR UPDATE OF state ON print_attempts FOR EACH ROW EXECUTE FUNCTION record_pilot_state('attempt');
CREATE TRIGGER audit_state AFTER INSERT OR UPDATE OF state ON shipments FOR EACH ROW EXECUTE FUNCTION record_pilot_state('shipment');

-- +goose Down
DROP FUNCTION record_pilot_state() CASCADE;
DROP TABLE local_mail, pilot_audit, sandbox_events, sandbox_charges, print_profiles;
DROP INDEX one_active_reservation, one_open_attempt, one_shipment, one_print_per_machine;
ALTER TABLE orders DROP COLUMN recipient, DROP COLUMN address, DROP COLUMN promised_at;
ALTER TABLE production_jobs DROP COLUMN bed_number;
