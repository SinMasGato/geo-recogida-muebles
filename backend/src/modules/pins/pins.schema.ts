import { z } from 'zod';

export const PIN_CATEGORIES = [
  'sofa',
  'silla',
  'mesa',
  'armario',
  'cama',
  'estanteria',
  'electrodomestico',
  'decoracion',
  'otros',
] as const;

export type PinCategory = (typeof PIN_CATEGORIES)[number];

export const PIN_PICKUP_MODES = ['calle', 'domicilio'] as const;
export type PinPickupMode = (typeof PIN_PICKUP_MODES)[number];

export const TRANSPORT_SIZES = [
  'a_pie',
  'coche',
  'furgoneta',
  'dos_personas',
] as const;
export type TransportSize = (typeof TRANSPORT_SIZES)[number];

export const CATEGORY_DEFAULT_TITLES: Record<PinCategory, string> = {
  sofa: 'Sofá disponible',
  silla: 'Silla / sillón disponible',
  mesa: 'Mesa disponible',
  armario: 'Armario / cómoda disponible',
  cama: 'Cama / somier disponible',
  estanteria: 'Estantería disponible',
  electrodomestico: 'Electrodoméstico disponible',
  decoracion: 'Objeto de decoración disponible',
  otros: 'Mueble / objeto disponible',
};

export const homeLogisticsSchema = z
  .object({
    floorNumber: z.number().int().min(-5).max(100).nullable().optional(),
    hasElevator: z.boolean().default(false),
    isDisassembled: z.boolean().default(false),
    needsHelpCarrying: z.boolean().default(false),
    transportSize: z.enum(TRANSPORT_SIZES).default('coche'),
    widthCm: z.number().int().positive().max(1000).nullable().optional(),
    heightCm: z.number().int().positive().max(1000).nullable().optional(),
    depthCm: z.number().int().positive().max(1000).nullable().optional(),
    dimensionsApprox: z
      .string()
      .trim()
      .max(60)
      .transform((v) => (v === '' ? undefined : v))
      .optional(),
    weightApproxKg: z.number().int().positive().max(1000).nullable().optional(),
    timeSlots: z
      .string()
      .trim()
      .max(120)
      .transform((v) => (v === '' ? undefined : v))
      .optional(),
  })
  .strict();

export type HomeLogisticsInput = z.infer<typeof homeLogisticsSchema>;

const basePinFields = {
  lat: z.number().min(-90, 'Latitud mínima -90').max(90, 'Latitud máxima 90'),
  lng: z.number().min(-180, 'Longitud mínima -180').max(180, 'Longitud máxima 180'),
  category: z.enum(PIN_CATEGORIES),
  title: z.string().trim().min(2).max(120).optional(),
  description: z
    .string()
    .trim()
    .max(500)
    .transform((v) => (v === '' ? undefined : v))
    .optional(),
  photoUrl: z.string().url('URL de foto inválida').max(500).optional(),
};

const streetPinSchema = z
  .object({
    ...basePinFields,
    pickupMode: z.literal('calle'),
    homeLogistics: z.undefined().optional(),
  })
  .strict();

const homePinSchema = z
  .object({
    ...basePinFields,
    pickupMode: z.literal('domicilio'),
    homeLogistics: homeLogisticsSchema,
  })
  .strict();

export const rawCreatePinSchema = z.discriminatedUnion('pickupMode', [
  streetPinSchema,
  homePinSchema,
]);

export const createPinSchema = z.preprocess((val: unknown) => {
  if (val && typeof val === 'object' && !('pickupMode' in val)) {
    return { ...(val as Record<string, unknown>), pickupMode: 'calle' };
  }
  return val;
}, rawCreatePinSchema);

export const pinIdParamSchema = z.object({
  id: z.string().uuid('Identificador de pin inválido'),
});

export const searchPinsSchema = z
  .object({
    // Modo 1: búsqueda por radio alrededor del usuario
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    radius: z.coerce.number().int().min(100).optional(),

    // Modo 2: búsqueda por rectángulo visible en pantalla móvil (bbox)
    minLat: z.coerce.number().min(-90).max(90).optional(),
    minLng: z.coerce.number().min(-180).max(180).optional(),
    maxLat: z.coerce.number().min(-90).max(90).optional(),
    maxLng: z.coerce.number().min(-180).max(180).optional(),

    category: z.enum(PIN_CATEGORIES).optional(),
    pickupMode: z.enum(PIN_PICKUP_MODES).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const hasRadiusMode = data.lat !== undefined && data.lng !== undefined;
    const hasBboxMode =
      data.minLat !== undefined &&
      data.minLng !== undefined &&
      data.maxLat !== undefined &&
      data.maxLng !== undefined;

    if (!hasRadiusMode && !hasBboxMode) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Debes indicar (lat y lng) o el rectángulo del mapa (minLat, minLng, maxLat, maxLng)',
      });
      return;
    }

    if (hasBboxMode) {
      if (data.minLat! >= data.maxLat! || data.minLng! >= data.maxLng!) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'El rectángulo del mapa (bbox) tiene coordenadas invertidas',
        });
      }
      // Anti-scraping: limita el recuadro máximo a ~30 km de lado
      if (data.maxLat! - data.minLat! > 0.3 || data.maxLng! - data.minLng! > 0.3) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Acerca un poco más el mapa para ver los muebles de la zona',
        });
      }
    }
  });

export type CreatePinInput = z.infer<typeof createPinSchema>;
export type SearchPinsInput = z.infer<typeof searchPinsSchema>;