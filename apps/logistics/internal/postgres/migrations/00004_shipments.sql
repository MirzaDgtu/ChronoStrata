CREATE TABLE shipments(
 id text PRIMARY KEY,
 order_id text NOT NULL,
 plan_id text NOT NULL,
 option_id text NOT NULL REFERENCES delivery_options(id),
 quantities jsonb NOT NULL,
 state text NOT NULL CHECK(state IN ('ready_for_pickup','delivered')),
 revision bigint NOT NULL DEFAULT 1,
 actor_id text,
 request_id text,
 delivered_at timestamptz,
 UNIQUE(actor_id,request_id)
);
CREATE INDEX shipments_plan ON shipments(plan_id);
