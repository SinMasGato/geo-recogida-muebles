-- Migración: Añadir soporte para recogida en domicilio, privacidad de ubicación y logística de medidas

DO $$ BEGIN
  CREATE TYPE pin_pickup_mode AS ENUM ('calle', 'domicilio');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE transport_size AS ENUM ('a_pie', 'coche', 'furgoneta', 'dos_personas');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

ALTER TABLE pins
  ADD COLUMN IF NOT EXISTS public_location GEOGRAPHY(Point, 4326) NULL,
  ADD COLUMN IF NOT EXISTS pickup_mode pin_pickup_mode NOT NULL DEFAULT 'calle';

CREATE TABLE IF NOT EXISTS pin_home_logistics (
  pin_id UUID PRIMARY KEY REFERENCES pins(id) ON DELETE CASCADE,
  floor_number SMALLINT NULL,
  has_elevator BOOLEAN NOT NULL DEFAULT FALSE,
  is_disassembled BOOLEAN NOT NULL DEFAULT FALSE,
  needs_help_carrying BOOLEAN NOT NULL DEFAULT FALSE,
  transport_size transport_size NOT NULL DEFAULT 'coche',
  width_cm SMALLINT NULL,
  height_cm SMALLINT NULL,
  depth_cm SMALLINT NULL,
  dimensions_approx VARCHAR(60) NULL,
  weight_approx_kg SMALLINT NULL,
  time_slots VARCHAR(120) NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_floor_range CHECK (floor_number IS NULL OR (floor_number >= -5 AND floor_number <= 100)),
  CONSTRAINT chk_weight_positive CHECK (weight_approx_kg IS NULL OR (weight_approx_kg > 0 AND weight_approx_kg <= 1000)),
  CONSTRAINT chk_dims_positive CHECK (
    (width_cm IS NULL OR width_cm > 0) AND
    (height_cm IS NULL OR height_cm > 0) AND
    (depth_cm IS NULL OR depth_cm > 0)
  )
);

DO $$ BEGIN
  CREATE TRIGGER trg_pin_home_logistics_updated_at
  BEFORE UPDATE ON pin_home_logistics
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

CREATE INDEX IF NOT EXISTS idx_pins_effective_location_gist ON pins USING GIST (COALESCE(public_location, location));
CREATE INDEX IF NOT EXISTS idx_pins_mode_status ON pins (pickup_mode, status);
CREATE INDEX IF NOT EXISTS idx_pin_home_logistics_transport ON pin_home_logistics (transport_size);
