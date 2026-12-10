import path from 'path';
import dotenv from 'dotenv';
import { z } from 'zod';

// Carga .env desde la raíz (E:\Proyectos\geo-recogida-muebles\.env)
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });
dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  HOST: z.string().min(1).default('127.0.0.1'),
  CORS_ORIGIN: z
    .string()
    .min(1)
    .default('http://localhost:5173')
    .refine(
      (value) =>
        value.split(',').every((origin) => {
          try {
            new URL(origin.trim());
            return true;
          } catch {
            return false;
          }
        }),
      { message: 'CORS_ORIGIN debe contener URLs válidas separadas por comas' },
    ),
  // Con 'none' el navegador exige cookies Secure; el controlador fuerza
  // secure=true automáticamente en ese caso, también en desarrollo/test.
  COOKIE_SAME_SITE: z.enum(['strict', 'lax', 'none']).default('strict'),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),

  DB_HOST: z.string().min(1),
  DB_PORT: z.coerce.number().int().positive().default(5432),
  DB_NAME: z.string().min(1),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string().min(1),

  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET debe tener al menos 32 caracteres'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET debe tener al menos 32 caracteres'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_DAYS: z.coerce.number().int().positive().default(7),

  DEFAULT_SEARCH_RADIUS_METERS: z.coerce.number().int().positive().default(5000),
  MAX_SEARCH_RADIUS_METERS: z.coerce.number().int().positive().default(10000),
  PIN_TTL_HOURS: z.coerce.number().int().positive().default(24),
  RESERVATION_TTL_HOURS: z.coerce.number().int().positive().default(2),
  MAX_ACTIVE_RESERVATIONS_PER_USER: z.coerce.number().int().positive().default(2),
  // URL base pública de la API. Se usa para construir uploadUrl en lugar de
  // fiarse del header Host, que un proxy mal configurado puede envenenar.
  API_PUBLIC_URL: z.string().url().default('http://localhost:4000'),
  MEDIA_PUBLIC_BASE_URL: z.string().url().default('http://localhost:4000/uploads'),
  CLEANUP_INTERVAL_SECONDS: z.coerce.number().int().min(15).default(60),
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  S3_ENDPOINT: z.string().url().optional(),
  S3_REGION: z.string().default('auto'),
  S3_BUCKET: z.string().min(1).optional(),
  S3_ACCESS_KEY_ID: z.string().min(1).optional(),
  S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
}).superRefine((data, ctx) => {
  if (data.STORAGE_DRIVER === 's3') {
    const required = ['S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'] as const;
    for (const key of required) {
      if (!data[key]) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `${key} es obligatorio cuando STORAGE_DRIVER=s3`,
        });
      }
    }
  }
});


const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Error en variables de entorno:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;