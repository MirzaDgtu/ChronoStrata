-- +goose Up
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE tariff_profiles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    version text NOT NULL,
    currency char(3) NOT NULL CONSTRAINT tariff_profiles_currency_check CHECK (currency ~ '^[A-Z]{3}$'),
    snapshot jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (version, currency)
);

CREATE TABLE model_files (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE model_versions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    model_file_id uuid NOT NULL REFERENCES model_files(id),
    version integer NOT NULL CONSTRAINT model_versions_version_check CHECK (version > 0),
    state text NOT NULL CONSTRAINT model_versions_state_check CHECK (state IN ('uploaded', 'processing', 'awaiting_confirmation', 'ready', 'rejected', 'superseded')),
    storage_key text NOT NULL,
    size_bytes bigint CONSTRAINT model_versions_size_bytes_check CHECK (size_bytes >= 0),
    sha256 text,
    metadata jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (model_file_id, version)
);

CREATE TABLE quotes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    model_version_id uuid NOT NULL REFERENCES model_versions(id),
    tariff_profile_id uuid NOT NULL REFERENCES tariff_profiles(id),
    version integer NOT NULL CONSTRAINT quotes_version_check CHECK (version > 0),
    state text NOT NULL CONSTRAINT quotes_state_check CHECK (state IN ('draft', 'pending_operator', 'offered', 'accepted', 'rejected', 'expired', 'superseded')),
    currency char(3) NOT NULL CONSTRAINT quotes_currency_check CHECK (currency ~ '^[A-Z]{3}$'),
    input_snapshot jsonb NOT NULL,
    output_snapshot jsonb NOT NULL,
    party_price bigint NOT NULL CONSTRAINT quotes_party_price_check CHECK (party_price >= 0),
    delivery_price bigint NOT NULL CONSTRAINT quotes_delivery_price_check CHECK (delivery_price >= 0),
    grand_total bigint NOT NULL CONSTRAINT quotes_grand_total_check CHECK (grand_total >= 0),
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT quotes_total_check CHECK (grand_total = party_price + delivery_price),
    UNIQUE (model_version_id, version)
);

CREATE TABLE quote_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    quote_id uuid NOT NULL REFERENCES quotes(id),
    part_key text NOT NULL,
    quantity integer NOT NULL CONSTRAINT quote_items_quantity_check CHECK (quantity > 0),
    requirements jsonb NOT NULL DEFAULT '{}',
    UNIQUE (quote_id, part_key)
);

CREATE TABLE orders (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    quote_id uuid NOT NULL UNIQUE REFERENCES quotes(id),
    state text NOT NULL CONSTRAINT orders_state_check CHECK (state IN ('awaiting_payment', 'queued', 'in_production', 'quality_control', 'ready_to_ship', 'shipped', 'completed', 'cancelled', 'manual_review')),
    currency char(3) NOT NULL CONSTRAINT orders_currency_check CHECK (currency ~ '^[A-Z]{3}$'),
    party_price bigint NOT NULL CONSTRAINT orders_party_price_check CHECK (party_price >= 0),
    delivery_price bigint NOT NULL CONSTRAINT orders_delivery_price_check CHECK (delivery_price >= 0),
    grand_total bigint NOT NULL CONSTRAINT orders_grand_total_check CHECK (grand_total >= 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT orders_total_check CHECK (grand_total = party_price + delivery_price)
);

CREATE TABLE payments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL REFERENCES orders(id),
    provider text NOT NULL,
    provider_payment_id text,
    provider_event_id text,
    state text NOT NULL CONSTRAINT payments_state_check CHECK (state IN ('pending', 'succeeded', 'failed', 'cancelled', 'requires_review')),
    amount bigint NOT NULL CONSTRAINT payments_amount_check CHECK (amount >= 0),
    currency char(3) NOT NULL CONSTRAINT payments_currency_check CHECK (currency ~ '^[A-Z]{3}$'),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (provider, provider_payment_id),
    UNIQUE (provider, provider_event_id)
);

CREATE TABLE refunds (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_id uuid NOT NULL REFERENCES payments(id),
    provider_refund_id text,
    state text NOT NULL CONSTRAINT refunds_state_check CHECK (state IN ('pending', 'processing', 'succeeded', 'failed', 'requires_review')),
    amount bigint NOT NULL CONSTRAINT refunds_amount_check CHECK (amount > 0),
    currency char(3) NOT NULL CONSTRAINT refunds_currency_check CHECK (currency ~ '^[A-Z]{3}$'),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (payment_id, provider_refund_id)
);

CREATE TABLE printers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL UNIQUE,
    state text NOT NULL CONSTRAINT printers_state_check CHECK (state IN ('active', 'inactive', 'maintenance')),
    build_x_mm integer NOT NULL CONSTRAINT printers_build_x_check CHECK (build_x_mm > 0),
    build_y_mm integer NOT NULL CONSTRAINT printers_build_y_check CHECK (build_y_mm > 0),
    build_z_mm integer NOT NULL CONSTRAINT printers_build_z_check CHECK (build_z_mm > 0),
    nozzle_mm numeric(5,2) NOT NULL CONSTRAINT printers_nozzle_check CHECK (nozzle_mm > 0),
    firmware text,
    profile text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE spools (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    material text NOT NULL,
    color text NOT NULL,
    remaining_milligrams bigint NOT NULL CONSTRAINT spools_remaining_check CHECK (remaining_milligrams >= 0),
    price_per_kilogram bigint NOT NULL CONSTRAINT spools_price_check CHECK (price_per_kilogram >= 0),
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE reservations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    quote_id uuid NOT NULL REFERENCES quotes(id),
    printer_id uuid NOT NULL REFERENCES printers(id),
    state text NOT NULL CONSTRAINT reservations_state_check CHECK (state IN ('active', 'consumed', 'released', 'expired')),
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT reservations_interval_check CHECK (ends_at > starts_at),
    CONSTRAINT reservations_no_active_overlap EXCLUDE USING gist (
        printer_id WITH =,
        tstzrange(starts_at, ends_at, '[)') WITH &&
    ) WHERE (state = 'active')
);

CREATE TABLE reservation_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    reservation_id uuid NOT NULL REFERENCES reservations(id),
    spool_id uuid NOT NULL REFERENCES spools(id),
    milligrams bigint NOT NULL CONSTRAINT reservation_items_milligrams_check CHECK (milligrams > 0),
    UNIQUE (reservation_id, spool_id)
);

CREATE TABLE production_jobs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL REFERENCES orders(id),
    printer_id uuid REFERENCES printers(id),
    state text NOT NULL CONSTRAINT production_jobs_state_check CHECK (state IN ('queued', 'assigned', 'printing', 'completed', 'failed', 'cancelled')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE production_job_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id uuid NOT NULL REFERENCES production_jobs(id),
    part_key text NOT NULL,
    planned_quantity integer NOT NULL CONSTRAINT production_job_items_quantity_check CHECK (planned_quantity > 0),
    UNIQUE (job_id, part_key)
);

CREATE TABLE print_attempts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id uuid NOT NULL REFERENCES production_jobs(id),
    attempt_number integer NOT NULL CONSTRAINT print_attempts_number_check CHECK (attempt_number > 0),
    state text NOT NULL CONSTRAINT print_attempts_state_check CHECK (state IN ('created', 'running', 'succeeded', 'failed', 'cancelled')),
    reason text,
    started_at timestamptz,
    ended_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (job_id, attempt_number)
);

CREATE TABLE print_attempt_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    attempt_id uuid NOT NULL REFERENCES print_attempts(id),
    part_key text NOT NULL,
    good_quantity integer NOT NULL CONSTRAINT print_attempt_items_good_check CHECK (good_quantity >= 0),
    defect_quantity integer NOT NULL CONSTRAINT print_attempt_items_defect_check CHECK (defect_quantity >= 0),
    UNIQUE (attempt_id, part_key)
);

CREATE TABLE shipments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL REFERENCES orders(id),
    provider text,
    external_id text,
    tracking_number text,
    state text NOT NULL CONSTRAINT shipments_state_check CHECK (state IN ('pending', 'handed_to_carrier', 'in_transit', 'delivered', 'failed', 'returned', 'cancelled')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (provider, external_id),
    UNIQUE (provider, tracking_number)
);

CREATE TABLE state_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entity_kind text NOT NULL CONSTRAINT state_events_kind_check CHECK (entity_kind IN ('model', 'quote', 'order', 'payment', 'refund', 'job', 'attempt', 'shipment', 'reservation')),
    entity_id uuid NOT NULL,
    from_state text NOT NULL,
    to_state text NOT NULL,
    actor text NOT NULL CONSTRAINT state_events_actor_check CHECK (actor IN ('system', 'customer', 'operator', 'administrator', 'worker', 'provider')),
    reason text,
    idempotency_key text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE idempotency_records (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    scope text NOT NULL,
    actor text NOT NULL,
    key text NOT NULL,
    request_hash text NOT NULL,
    response_snapshot jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (scope, actor, key)
);

-- +goose Down
DROP TABLE IF EXISTS idempotency_records;
DROP TABLE IF EXISTS state_events;
DROP TABLE IF EXISTS shipments;
DROP TABLE IF EXISTS print_attempt_items;
DROP TABLE IF EXISTS print_attempts;
DROP TABLE IF EXISTS production_job_items;
DROP TABLE IF EXISTS production_jobs;
DROP TABLE IF EXISTS reservation_items;
DROP TABLE IF EXISTS reservations;
DROP TABLE IF EXISTS spools;
DROP TABLE IF EXISTS printers;
DROP TABLE IF EXISTS refunds;
DROP TABLE IF EXISTS payments;
DROP TABLE IF EXISTS orders;
DROP TABLE IF EXISTS quote_items;
DROP TABLE IF EXISTS quotes;
DROP TABLE IF EXISTS model_versions;
DROP TABLE IF EXISTS model_files;
DROP TABLE IF EXISTS tariff_profiles;
