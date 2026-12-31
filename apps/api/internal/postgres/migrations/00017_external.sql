-- +goose Up
ALTER TABLE order_shipments DROP CONSTRAINT order_shipments_state_check,
 ADD CHECK(state IN ('pending','ready_for_pickup','ready_for_courier','dispatch_pending','delivered'));
