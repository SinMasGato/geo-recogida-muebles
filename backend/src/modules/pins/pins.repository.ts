import { query, withTransaction } from '../../config/database';
import {
  HomeLogisticsInput,
  PinCategory,
  PinPickupMode,
  TransportSize,
} from './pins.schema';

export type PinStatus = 'disponible' | 'reservado' | 'recogido' | 'expirado';

export interface PinSummaryRow {
  id: string;
  title: string;
  category: PinCategory;
  pickup_mode: PinPickupMode;
  status: PinStatus;
  lat: number;
  lng: number;
  is_location_approximate: boolean;
  photo_url: string | null;
  distance_meters: number | null;
  created_by: string;
  reserved_by: string | null;
  reservation_expires_at: Date | null;
  expires_at: Date;
  created_at: Date;
}

export interface HomeLogisticsRow {
  floor_number: number | null;
  has_elevator: boolean;
  is_disassembled: boolean;
  needs_help_carrying: boolean;
  transport_size: TransportSize;
  width_cm: number | null;
  height_cm: number | null;
  depth_cm: number | null;
  dimensions_approx: string | null;
  weight_approx_kg: number | null;
  time_slots: string | null;
}

export interface PinDetailRow extends PinSummaryRow {
  description: string | null;
  reserved_at: Date | null;
  collected_at: Date | null;
  creator_name: string;
  home_logistics: HomeLogisticsRow | null;
}

export type ReservePinOutcome =
  | { status: 'not_found' }
  | { status: 'own_pin' }
  | { status: 'limit_reached' }
  | { status: 'not_available' }
  | { status: 'reserved'; pin: PinSummaryRow };

const EFFECTIVE_STATUS_SQL = `
  CASE
    WHEN p.status = 'reservado' AND p.reservation_expires_at <= NOW() THEN 'disponible'::pin_status
    ELSE p.status
  END
`;

const EFFECTIVE_RESERVED_BY_SQL = `
  CASE
    WHEN p.status = 'reservado' AND p.reservation_expires_at <= NOW() THEN NULL
    ELSE p.reserved_by
  END
`;

const EFFECTIVE_RES_EXPIRES_SQL = `
  CASE
    WHEN p.status = 'reservado' AND p.reservation_expires_at <= NOW() THEN NULL
    ELSE p.reservation_expires_at
  END
`;

const EFFECTIVE_LAT_SQL = (userParamIdx?: number) => `
  ROUND(
    CASE
      WHEN p.pickup_mode = 'calle' THEN ST_Y(p.location::geometry)
      ${userParamIdx ? `WHEN p.created_by = $${userParamIdx}::uuid THEN ST_Y(p.location::geometry)` : ''}
      ${userParamIdx ? `WHEN p.reserved_by = $${userParamIdx}::uuid AND p.status = 'reservado' AND (p.reservation_expires_at IS NULL OR p.reservation_expires_at > NOW()) THEN ST_Y(p.location::geometry)` : ''}
      ELSE ST_Y(COALESCE(p.public_location, p.location)::geometry)
    END::numeric, 5
  )::float8
`;

const EFFECTIVE_LNG_SQL = (userParamIdx?: number) => `
  ROUND(
    CASE
      WHEN p.pickup_mode = 'calle' THEN ST_X(p.location::geometry)
      ${userParamIdx ? `WHEN p.created_by = $${userParamIdx}::uuid THEN ST_X(p.location::geometry)` : ''}
      ${userParamIdx ? `WHEN p.reserved_by = $${userParamIdx}::uuid AND p.status = 'reservado' AND (p.reservation_expires_at IS NULL OR p.reservation_expires_at > NOW()) THEN ST_X(p.location::geometry)` : ''}
      ELSE ST_X(COALESCE(p.public_location, p.location)::geometry)
    END::numeric, 5
  )::float8
`;

const IS_APPROXIMATE_SQL = (userParamIdx?: number) => `
  CASE
    WHEN p.pickup_mode = 'domicilio' AND NOT (
      ${userParamIdx ? `p.created_by = $${userParamIdx}::uuid OR (p.reserved_by = $${userParamIdx}::uuid AND p.status = 'reservado' AND (p.reservation_expires_at IS NULL OR p.reservation_expires_at > NOW()))` : 'FALSE'}
    ) THEN TRUE
    ELSE FALSE
  END
`;

function computeDeterministicFuzz(seed: string): { distanceMeters: number; azimuthRadians: number } {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = ((hash << 5) - hash + seed.charCodeAt(i)) | 0;
  }
  const distance = 80 + (Math.abs(hash) % 40);
  const azimuth = ((Math.abs(hash >> 3) % 360) * Math.PI) / 180;
  return { distanceMeters: distance, azimuthRadians: azimuth };
}

export const pinsRepository = {
  async hasRecentDuplicateNear(
    userId: string,
    lng: number,
    lat: number,
    radiusMeters = 15
  ): Promise<boolean> {
    const res = await query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1
         FROM pins
         WHERE created_by = $1
           AND created_at > NOW() - INTERVAL '10 minutes'
           AND status IN ('disponible', 'reservado')
           AND ST_DWithin(
             location,
             ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography,
             $4
           )
       ) AS exists`,
      [userId, lng, lat, radiusMeters]
    );
    return res.rows[0].exists;
  },

  async create(params: {
    userId: string;
    title: string;
    description: string | null;
    category: PinCategory;
    pickupMode: PinPickupMode;
    lng: number;
    lat: number;
    photoUrl: string | null;
    ttlHours: number;
    homeLogistics?: HomeLogisticsInput;
  }): Promise<PinSummaryRow> {
    return withTransaction(async (client) => {
      const isDomicilio = params.pickupMode === 'domicilio';

      let publicLocationSql = 'NULL::geography';
      const values: unknown[] = [
        params.userId,
        params.title,
        params.description,
        params.category,
        params.pickupMode,
        params.lng,
        params.lat,
        params.photoUrl,
        params.ttlHours,
      ];

      if (isDomicilio) {
        const fuzz = computeDeterministicFuzz(`${params.userId}:${params.title}`);
        values.push(fuzz.distanceMeters, fuzz.azimuthRadians);
        publicLocationSql = `ST_Project(ST_SetSRID(ST_MakePoint($6, $7), 4326)::geography, $${values.length - 1}::float8, $${values.length}::float8)::geography`;
      }

      const pinRes = await client.query<PinSummaryRow>(
        `INSERT INTO pins (
           created_by,
           title,
           description,
           category,
           pickup_mode,
           location,
           public_location,
           photo_url,
           expires_at
         )
         VALUES (
           $1::uuid,
           $2,
           $3,
           $4,
           $5::pin_pickup_mode,
           ST_SetSRID(ST_MakePoint($6, $7), 4326)::geography,
           ${publicLocationSql},
           $8,
           NOW() + ($9 * INTERVAL '1 hour')
         )
         RETURNING
           id,
           title,
           category,
           pickup_mode,
           status,
           ROUND(ST_Y(location::geometry)::numeric, 5)::float8 AS lat,
           ROUND(ST_X(location::geometry)::numeric, 5)::float8 AS lng,
           FALSE AS is_location_approximate,
           photo_url,
           NULL::float8 AS distance_meters,
           created_by,
           reserved_by,
           reservation_expires_at,
           expires_at,
           created_at`,
        values
      );

      const createdPin = pinRes.rows[0];

      if (isDomicilio && params.homeLogistics) {
        await client.query(
          `INSERT INTO pin_home_logistics (
             pin_id,
             floor_number,
             has_elevator,
             is_disassembled,
             needs_help_carrying,
             transport_size,
             width_cm,
             height_cm,
             depth_cm,
             dimensions_approx,
             weight_approx_kg,
             time_slots
           )
           VALUES ($1::uuid, $2, $3, $4, $5, $6::transport_size, $7, $8, $9, $10, $11, $12)`,
          [
            createdPin.id,
            params.homeLogistics.floorNumber ?? null,
            params.homeLogistics.hasElevator ?? false,
            params.homeLogistics.isDisassembled ?? false,
            params.homeLogistics.needsHelpCarrying ?? false,
            params.homeLogistics.transportSize ?? 'coche',
            params.homeLogistics.widthCm ?? null,
            params.homeLogistics.heightCm ?? null,
            params.homeLogistics.depthCm ?? null,
            params.homeLogistics.dimensionsApprox ?? null,
            params.homeLogistics.weightApproxKg ?? null,
            params.homeLogistics.timeSlots ?? null,
          ]
        );
      }

      return createdPin;
    });
  },

  async searchByRadius(params: {
    lng: number;
    lat: number;
    radiusMeters: number;
    category?: PinCategory;
    pickupMode?: PinPickupMode;
    currentUserId?: string;
    limit?: number;
  }): Promise<PinSummaryRow[]> {
    const values: unknown[] = [params.lng, params.lat, params.radiusMeters];
    let userIdx: number | undefined;
    if (params.currentUserId) {
      values.push(params.currentUserId);
      userIdx = values.length;
    }

    let categoryClause = '';
    if (params.category) {
      values.push(params.category);
      categoryClause = `AND p.category = $${values.length}`;
    }

    let modeClause = '';
    if (params.pickupMode) {
      values.push(params.pickupMode);
      modeClause = `AND p.pickup_mode = $${values.length}::pin_pickup_mode`;
    }

    values.push(params.limit ?? 100);
    const limitParam = `$${values.length}`;

    const res = await query<PinSummaryRow>(
      `SELECT
         p.id,
         p.title,
         p.category,
         p.pickup_mode,
         ${EFFECTIVE_STATUS_SQL} AS status,
         ${EFFECTIVE_LAT_SQL(userIdx)} AS lat,
         ${EFFECTIVE_LNG_SQL(userIdx)} AS lng,
         ${IS_APPROXIMATE_SQL(userIdx)} AS is_location_approximate,
         p.photo_url,
         ROUND(
           ST_Distance(
             COALESCE(p.public_location, p.location),
             ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography
           )
         )::float8 AS distance_meters,
         p.created_by,
         ${EFFECTIVE_RESERVED_BY_SQL} AS reserved_by,
         ${EFFECTIVE_RES_EXPIRES_SQL} AS reservation_expires_at,
         p.expires_at,
         p.created_at
       FROM pins p
       WHERE p.status IN ('disponible', 'reservado')
         AND p.expires_at > NOW()
         AND ST_DWithin(
           COALESCE(p.public_location, p.location),
           ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography,
           $3
         )
         ${categoryClause}
         ${modeClause}
       ORDER BY distance_meters ASC
       LIMIT ${limitParam}`,
      values
    );
    return res.rows;
  },

  async searchByBbox(params: {
    minLng: number;
    minLat: number;
    maxLng: number;
    maxLat: number;
    userLng?: number;
    userLat?: number;
    category?: PinCategory;
    pickupMode?: PinPickupMode;
    currentUserId?: string;
    limit?: number;
  }): Promise<PinSummaryRow[]> {
    const values: unknown[] = [params.minLng, params.minLat, params.maxLng, params.maxLat];

    let userIdx: number | undefined;
    if (params.currentUserId) {
      values.push(params.currentUserId);
      userIdx = values.length;
    }

    let distanceSelect = 'NULL::float8 AS distance_meters';
    if (params.userLng !== undefined && params.userLat !== undefined) {
      values.push(params.userLng, params.userLat);
      const lngIdx = values.length - 1;
      const latIdx = values.length;
      distanceSelect = `ROUND(
        ST_Distance(
          COALESCE(p.public_location, p.location),
          ST_SetSRID(ST_MakePoint($${lngIdx}, $${latIdx}), 4326)::geography
        )
      )::float8 AS distance_meters`;
    }

    let categoryClause = '';
    if (params.category) {
      values.push(params.category);
      categoryClause = `AND p.category = $${values.length}`;
    }

    let modeClause = '';
    if (params.pickupMode) {
      values.push(params.pickupMode);
      modeClause = `AND p.pickup_mode = $${values.length}::pin_pickup_mode`;
    }

    values.push(params.limit ?? 100);
    const limitParam = `$${values.length}`;

    // Castear el envelope a ::geography permite aprovechar el índice espacial GIST
    const res = await query<PinSummaryRow>(
      `SELECT
         p.id,
         p.title,
         p.category,
         p.pickup_mode,
         ${EFFECTIVE_STATUS_SQL} AS status,
         ${EFFECTIVE_LAT_SQL(userIdx)} AS lat,
         ${EFFECTIVE_LNG_SQL(userIdx)} AS lng,
         ${IS_APPROXIMATE_SQL(userIdx)} AS is_location_approximate,
         p.photo_url,
         ${distanceSelect},
         p.created_by,
         ${EFFECTIVE_RESERVED_BY_SQL} AS reserved_by,
         ${EFFECTIVE_RES_EXPIRES_SQL} AS reservation_expires_at,
         p.expires_at,
         p.created_at
       FROM pins p
       WHERE p.status IN ('disponible', 'reservado')
         AND p.expires_at > NOW()
         AND ST_Intersects(
           COALESCE(p.public_location, p.location),
           ST_MakeEnvelope($1, $2, $3, $4, 4326)::geography
         )
         ${categoryClause}
         ${modeClause}
       ORDER BY p.created_at DESC
       LIMIT ${limitParam}`,
      values
    );
    return res.rows;
  },

  async findMine(
    userId: string
  ): Promise<{ published: PinSummaryRow[]; reserved: PinSummaryRow[] }> {
    // $1 es siempre el usuario actual: las coordenadas reales se desvelan
    // para sus propias publicaciones y para las reservas activas.
    const mineSelect = `
      SELECT
        p.id,
        p.title,
        p.category,
        p.pickup_mode,
        ${EFFECTIVE_STATUS_SQL} AS status,
        ${EFFECTIVE_LAT_SQL(1)} AS lat,
        ${EFFECTIVE_LNG_SQL(1)} AS lng,
        ${IS_APPROXIMATE_SQL(1)} AS is_location_approximate,
        p.photo_url,
        NULL::float8 AS distance_meters,
        p.created_by,
        ${EFFECTIVE_RESERVED_BY_SQL} AS reserved_by,
        ${EFFECTIVE_RES_EXPIRES_SQL} AS reservation_expires_at,
        p.expires_at,
        p.created_at
      FROM pins p
    `;

    const [published, reserved] = await Promise.all([
      query<PinSummaryRow>(
        `${mineSelect}
         WHERE p.created_by = $1
           AND p.status <> 'expirado'
           AND p.expires_at > NOW()
         ORDER BY p.created_at DESC
         LIMIT 100`,
        [userId]
      ),
      query<PinSummaryRow>(
        `${mineSelect}
         WHERE p.reserved_by = $1
           AND p.status = 'reservado'
           AND p.reservation_expires_at > NOW()
           AND p.expires_at > NOW()
         ORDER BY p.created_at DESC
         LIMIT 100`,
        [userId]
      ),
    ]);

    return { published: published.rows, reserved: reserved.rows };
  },

  async findById(pinId: string, currentUserId?: string): Promise<PinDetailRow | null> {
    const values: unknown[] = [pinId];
    let userIdx: number | undefined;
    if (currentUserId) {
      values.push(currentUserId);
      userIdx = values.length;
    }

    const res = await query<PinDetailRow>(
      `SELECT
         p.id,
         p.title,
         p.description,
         p.category,
         p.pickup_mode,
         ${EFFECTIVE_STATUS_SQL} AS status,
         ${EFFECTIVE_LAT_SQL(userIdx)} AS lat,
         ${EFFECTIVE_LNG_SQL(userIdx)} AS lng,
         ${IS_APPROXIMATE_SQL(userIdx)} AS is_location_approximate,
         p.photo_url,
         NULL::float8 AS distance_meters,
         p.created_by,
         ${EFFECTIVE_RESERVED_BY_SQL} AS reserved_by,
         p.reserved_at,
         ${EFFECTIVE_RES_EXPIRES_SQL} AS reservation_expires_at,
         p.collected_at,
         p.expires_at,
         p.created_at,
         u.display_name AS creator_name,
         CASE
           WHEN hl.pin_id IS NOT NULL THEN
             json_build_object(
               'floor_number', hl.floor_number,
               'has_elevator', hl.has_elevator,
               'is_disassembled', hl.is_disassembled,
               'needs_help_carrying', hl.needs_help_carrying,
               'transport_size', hl.transport_size,
               'width_cm', hl.width_cm,
               'height_cm', hl.height_cm,
               'depth_cm', hl.depth_cm,
               'dimensions_approx', hl.dimensions_approx,
               'weight_approx_kg', hl.weight_approx_kg,
               'time_slots', hl.time_slots
             )
           ELSE NULL
         END AS home_logistics
       FROM pins p
       JOIN users u ON u.id = p.created_by
       LEFT JOIN pin_home_logistics hl ON hl.pin_id = p.id
       WHERE p.id = $1`,
      values
    );
    return res.rows[0] || null;
  },

  async reserveAtomic(params: {
    pinId: string;
    userId: string;
    reservationTtlHours: number;
    maxActiveReservations: number;
  }): Promise<ReservePinOutcome> {
    return withTransaction(async (client) => {
      // 1. Bloquea la fila del usuario para serializar reservas concurrentes de la misma cuenta
      await client.query(`SELECT id FROM users WHERE id = $1 FOR UPDATE`, [params.userId]);

      // 2. Comprueba existencia y propiedad del pin
      const pinCheck = await client.query<{ id: string; created_by: string }>(
        `SELECT id, created_by FROM pins WHERE id = $1`,
        [params.pinId]
      );
      if (pinCheck.rowCount === 0) {
        return { status: 'not_found' };
      }
      if (pinCheck.rows[0].created_by === params.userId) {
        return { status: 'own_pin' };
      }

      // 3. Cuenta solo reservas activas y aún vigentes del usuario
      const countRes = await client.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count
         FROM pins
         WHERE reserved_by = $1
           AND status = 'reservado'
           AND reservation_expires_at > NOW()
           AND expires_at > NOW()`,
        [params.userId]
      );
      if (Number(countRes.rows[0].count) >= params.maxActiveReservations) {
        return { status: 'limit_reached' };
      }

      // 4. UPDATE atómico condicional: solo reserva si sigue libre (o si la reserva previa venció)
      // Como el usuario acaba de reservar, recibe la coordenada real desvelada
      const updateRes = await client.query<PinSummaryRow>(
        `UPDATE pins
         SET status = 'reservado',
             reserved_by = $1,
             reserved_at = NOW(),
             reservation_expires_at = NOW() + ($2 * INTERVAL '1 hour')
         WHERE id = $3
           AND expires_at > NOW()
           AND (
             status = 'disponible'
             OR (status = 'reservado' AND reservation_expires_at <= NOW())
           )
         RETURNING
           id,
           title,
           category,
           pickup_mode,
           status,
           ROUND(ST_Y(location::geometry)::numeric, 5)::float8 AS lat,
           ROUND(ST_X(location::geometry)::numeric, 5)::float8 AS lng,
           FALSE AS is_location_approximate,
           photo_url,
           NULL::float8 AS distance_meters,
           created_by,
           reserved_by,
           reservation_expires_at,
           expires_at,
           created_at`,
        [params.userId, params.reservationTtlHours, params.pinId]
      );

      if (updateRes.rowCount === 0) {
        return { status: 'not_available' };
      }

      return { status: 'reserved', pin: updateRes.rows[0] };
    });
  },

  async releaseReservation(
    pinId: string,
    userId: string,
    isAdmin: boolean
  ): Promise<PinSummaryRow | null> {
    const res = await query<PinSummaryRow>(
      `UPDATE pins
       SET status = 'disponible',
           reserved_by = NULL,
           reserved_at = NULL,
           reservation_expires_at = NULL
       WHERE id = $1
         AND status = 'reservado'
         AND expires_at > NOW()
         AND ($2::boolean = TRUE OR reserved_by = $3)
       RETURNING
         id,
         title,
         category,
         pickup_mode,
         status,
         ROUND(ST_Y(location::geometry)::numeric, 5)::float8 AS lat,
         ROUND(ST_X(location::geometry)::numeric, 5)::float8 AS lng,
         FALSE AS is_location_approximate,
         photo_url,
         NULL::float8 AS distance_meters,
         created_by,
         reserved_by,
         reservation_expires_at,
         expires_at,
         created_at`,
      [pinId, isAdmin, userId]
    );
    return res.rows[0] || null;
  },

  async markCollected(
    pinId: string,
    userId: string,
    isAdmin: boolean
  ): Promise<PinSummaryRow | null> {
    const res = await query<PinSummaryRow>(
      `UPDATE pins
       SET status = 'recogido',
           collected_at = NOW()
       WHERE id = $1
         AND status IN ('disponible', 'reservado')
         AND expires_at > NOW()
         AND (
           $2::boolean = TRUE
           OR created_by = $3
           OR (status = 'reservado' AND reserved_by = $3)
         )
       RETURNING
         id,
         title,
         category,
         pickup_mode,
         status,
         ROUND(ST_Y(location::geometry)::numeric, 5)::float8 AS lat,
         ROUND(ST_X(location::geometry)::numeric, 5)::float8 AS lng,
         FALSE AS is_location_approximate,
         photo_url,
         NULL::float8 AS distance_meters,
         created_by,
         reserved_by,
         reservation_expires_at,
         expires_at,
         created_at`,
      [pinId, isAdmin, userId]
    );
    return res.rows[0] || null;
  },

  async deletePin(
    pinId: string,
    userId: string,
    isAdmin: boolean
  ): Promise<{ photoUrl: string | null } | undefined> {
    // RETURNING photo_url: el servicio la necesita para borrar el archivo después.
    // DELETE ... RETURNING es atómico, así que no hay ventana de carrera con otra petición.
    const res = await query<{ photo_url: string | null }>(
      `DELETE FROM pins
       WHERE id = $1
         AND ($2::boolean = TRUE OR (created_by = $3 AND status = 'disponible'))
       RETURNING photo_url`,
      [pinId, isAdmin, userId]
    );
    const row = res.rows[0];
    return row ? { photoUrl: row.photo_url } : undefined;
  },

  async releaseExpiredReservations(): Promise<PinSummaryRow[]> {
    const res = await query<PinSummaryRow>(
      `UPDATE pins
       SET status = 'disponible',
           reserved_by = NULL,
           reserved_at = NULL,
           reservation_expires_at = NULL
       WHERE status = 'reservado'
         AND reservation_expires_at <= NOW()
         AND expires_at > NOW()
       RETURNING
         id,
         title,
         category,
         pickup_mode,
         status,
         ROUND(ST_Y(location::geometry)::numeric, 5)::float8 AS lat,
         ROUND(ST_X(location::geometry)::numeric, 5)::float8 AS lng,
         FALSE AS is_location_approximate,
         photo_url,
         NULL::float8 AS distance_meters,
         created_by,
         reserved_by,
         reservation_expires_at,
         expires_at,
         created_at`
    );
    return res.rows;
  },

  async expireOverduePins(): Promise<Array<{ id: string; photo_url: string | null }>> {
    const res = await query<{ id: string; photo_url: string | null }>(
      `UPDATE pins
       SET status = 'expirado',
           reserved_by = NULL,
           reserved_at = NULL,
           reservation_expires_at = NULL
       WHERE status IN ('disponible', 'reservado')
         AND expires_at <= NOW()
       RETURNING id, photo_url`
    );
    return res.rows;
  },
};