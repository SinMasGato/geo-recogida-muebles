-- Extensiones necesarias: cálculos geográficos y generación segura de UUIDs
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Tipos ENUM estrictos para evitar valores inválidos en BD
DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('user', 'admin');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE pin_status AS ENUM ('disponible', 'reservado', 'recogido', 'expirado');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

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

-- Función reutilizable para actualizar automáticamente la columna updated_at
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 1. Tabla de usuarios
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name VARCHAR(80) NOT NULL,
  role user_role NOT NULL DEFAULT 'user',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_users_email_lowercase CHECK (email = LOWER(email))
);

CREATE TRIGGER trg_users_updated_at
BEFORE UPDATE ON users
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 2. Tabla de Refresh Tokens con soporte de rotación y detección de robo
CREATE TABLE IF NOT EXISTS refresh_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family_id UUID NOT NULL,
  token_hash VARCHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NULL,
  replaced_by_token_id UUID NULL REFERENCES refresh_tokens(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_family ON refresh_tokens(family_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens(user_id);

-- 3. Tabla principal de pines geoespaciales (muebles/objetos)
CREATE TABLE IF NOT EXISTS pins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reserved_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  title VARCHAR(120) NOT NULL,
  description TEXT NULL,
  category VARCHAR(50) NOT NULL,
  location GEOGRAPHY(Point, 4326) NOT NULL,
  public_location GEOGRAPHY(Point, 4326) NULL,
  pickup_mode pin_pickup_mode NOT NULL DEFAULT 'calle',
  photo_url TEXT NULL,
  status pin_status NOT NULL DEFAULT 'disponible',
  -- Defensa en profundidad: la app valida, pero la BD también debe rechazar categorías inventadas
  CONSTRAINT chk_pins_category CHECK (category IN (
    'sofa', 'silla', 'mesa', 'armario', 'cama', 'estanteria',
    'electrodomestico', 'decoracion', 'otros'
  )),
  reserved_at TIMESTAMPTZ NULL,
  reservation_expires_at TIMESTAMPTZ NULL,
  collected_at TIMESTAMPTZ NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_pins_expires_after_created CHECK (expires_at > created_at),
  CONSTRAINT chk_pins_reserved_consistency CHECK (
    (status = 'reservado' AND reserved_by IS NOT NULL AND reserved_at IS NOT NULL AND reservation_expires_at IS NOT NULL)
    OR (status <> 'reservado')
  ),
  CONSTRAINT chk_pins_collected_consistency CHECK (
    (status = 'recogido' AND collected_at IS NOT NULL)
    OR (status <> 'recogido')
  )
);

CREATE TRIGGER trg_pins_updated_at
BEFORE UPDATE ON pins
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Índice espacial GIST: acelera búsquedas por radio (ST_DWithin) en milisegundos
CREATE INDEX IF NOT EXISTS idx_pins_location_gist ON pins USING GIST (location);

-- Índice para filtrar pines visibles y vigentes en tiempo real
CREATE INDEX IF NOT EXISTS idx_pins_status_expires ON pins (status, expires_at);
CREATE INDEX IF NOT EXISTS idx_pins_effective_location_gist ON pins USING GIST (COALESCE(public_location, location));
CREATE INDEX IF NOT EXISTS idx_pins_mode_status ON pins (pickup_mode, status);

-- Índice parcial: solo indexa filas reservadas para validar el límite de 2 reservas/usuario
CREATE INDEX IF NOT EXISTS idx_pins_reserved_by_active
  ON pins (reserved_by) WHERE status = 'reservado';

-- Índice anti-spam: agiliza la comprobación de pines recientes del mismo usuario
CREATE INDEX IF NOT EXISTS idx_pins_created_by_recent
  ON pins (created_by, created_at DESC);

-- 4. Tabla satélite 1:1 para logística de recogida en domicilio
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

CREATE TRIGGER trg_pin_home_logistics_updated_at
BEFORE UPDATE ON pin_home_logistics
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX IF NOT EXISTS idx_pin_home_logistics_transport ON pin_home_logistics (transport_size);

-- 5. Tabla inmutable de auditoría de seguridad y moderación
CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Sin FK: borrar un usuario no debe poder alterar el registro histórico.
  -- El UUID se conserva aunque el usuario ya no exista.
  actor_id UUID NULL,
  action VARCHAR(60) NOT NULL,
  entity_type VARCHAR(40) NOT NULL,
  entity_id UUID NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address INET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at DESC);

-- Inmutabilidad real en la BD: ni la propia app puede borrar o alterar la auditoría.
-- CREATE OR REPLACE + DROP TRIGGER IF EXISTS mantiene el script idempotente.
CREATE OR REPLACE FUNCTION prevent_audit_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs es inmutable: no se permiten UPDATE ni DELETE';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_immutable ON audit_logs;
CREATE TRIGGER trg_audit_immutable
BEFORE UPDATE OR DELETE ON audit_logs
FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();