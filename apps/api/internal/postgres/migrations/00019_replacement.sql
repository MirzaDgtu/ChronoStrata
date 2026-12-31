-- +goose Up
ALTER TABLE order_shipments DROP CONSTRAINT order_shipments_state_check,
 DROP CONSTRAINT order_shipments_kind_check,
 ADD CHECK(state IN ('pending','ready_for_pickup','ready_for_courier','dispatch_pending','delivered','cancelled')),
 ADD CHECK(kind IN ('outbound','replacement','reprint','return'));
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION guard_pickup_completion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.state='completed' AND OLD.state='ready_to_ship' THEN
   IF NEW.delivery_snapshot IS NULL
      OR EXISTS(SELECT FROM order_shipments WHERE order_id=NEW.id AND kind IN ('outbound','replacement') AND state NOT IN ('cancelled','delivered'))
      OR (SELECT expected FROM fulfillment_plans WHERE order_id=NEW.id) IS DISTINCT FROM
       (SELECT jsonb_object_agg(part,units) FROM (
          SELECT item.key AS part,sum(item.value::bigint) AS units
          FROM order_shipments s CROSS JOIN LATERAL jsonb_each_text(s.quantities) item
          WHERE order_id=NEW.id AND state='delivered' AND kind IN ('outbound','replacement') GROUP BY item.key
       ) delivered)
      OR NOT EXISTS(SELECT FROM fulfillment_plans WHERE order_id=NEW.id)
   THEN RAISE EXCEPTION 'incomplete fulfillment' USING ERRCODE='23514';
   END IF;
 END IF;
 RETURN NEW;
END;
$$;
-- +goose StatementEnd
