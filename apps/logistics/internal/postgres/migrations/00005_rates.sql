ALTER TABLE shipments
 ADD COLUMN actual_grams bigint CHECK(actual_grams>0),
 ADD COLUMN actual_cost bigint CHECK(actual_cost>=0),
 DROP CONSTRAINT shipments_state_check,
 ADD CHECK(state IN ('ready_for_pickup','ready_for_courier','delivered'));

ALTER TABLE delivery_options ADD COLUMN packing jsonb;
CREATE TABLE rate_profiles(
 origin_id text NOT NULL REFERENCES origins(id),
 method text NOT NULL,
 version text NOT NULL,
 config jsonb NOT NULL,
 enabled boolean NOT NULL DEFAULT false,
 PRIMARY KEY(origin_id,method)
);
INSERT INTO rate_profiles VALUES ('derbent-test','courier','courier-test-1',
'{"zone":{"prefix":"test/","exclude":["test/closed"],"weekdays":[1,2,3,4,5],"start":10,"end":17},
 "boxes":[{"id":"small","inside":[150,150,100],"outside":[160,160,110],"grams":40,"cost":500,"protection":2}],
 "rules":[{"version":"light","limit":500,"fixed":25000},{"version":"heavy","floor":501,"limit":2000,"fixed":32000}]}',true);
