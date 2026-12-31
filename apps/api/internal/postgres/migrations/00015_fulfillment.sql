-- +goose Up
CREATE TABLE fulfillment_plans(
 id uuid PRIMARY KEY,
 order_id uuid NOT NULL UNIQUE REFERENCES orders(id),
 revision bigint NOT NULL DEFAULT 1,
 expected jsonb NOT NULL,
 UNIQUE(order_id,id)
);
CREATE TABLE order_shipments(
 order_id uuid NOT NULL,
 shipment_id uuid NOT NULL UNIQUE,
 plan_id uuid NOT NULL,
 quantities jsonb NOT NULL,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','ready_for_pickup','delivered')),
 revision bigint NOT NULL DEFAULT 0,
 PRIMARY KEY(order_id,shipment_id),
 FOREIGN KEY(order_id,plan_id) REFERENCES fulfillment_plans(order_id,id)
);
-- +goose StatementBegin
CREATE FUNCTION guard_pickup_completion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.state='completed' AND OLD.state='ready_to_ship' THEN
   IF NEW.delivery_snapshot IS NULL
      OR NOT EXISTS(SELECT FROM order_shipments WHERE order_id=NEW.id)
      OR EXISTS(SELECT FROM order_shipments WHERE order_id=NEW.id AND state<>'delivered') THEN
     RAISE EXCEPTION 'incomplete fulfillment' USING ERRCODE='23514';
   END IF;
 END IF;
 RETURN NEW;
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER guard_pickup BEFORE UPDATE OF state ON orders FOR EACH ROW EXECUTE FUNCTION guard_pickup_completion();
