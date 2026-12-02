import { z } from 'zod';

export const registerSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Correo electrÃ³nico invÃ¡lido').max(255),
    password: z
      .string()
      .min(8, 'La contraseÃ±a debe tener al menos 8 caracteres')
      .max(72, 'La contraseÃ±a no puede superar los 72 caracteres')
      .regex(/[A-Z]/, 'Debe incluir al menos una letra mayÃºscula')
      .regex(/[0-9]/, 'Debe incluir al menos un nÃºmero')
      .regex(/[^A-Za-z0-9]/, 'Debe incluir al menos un carácter especial'),
    displayName: z
      .string()
      .trim()
      .min(2, 'El nombre debe tener al menos 2 caracteres')
      .max(80),
  })
  .strict();

export const loginSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Correo electrÃ³nico invÃ¡lido'),
    password: z.string().min(1, 'La contraseÃ±a es obligatoria').max(72),
  })
  .strict();

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
