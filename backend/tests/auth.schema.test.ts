import { describe, expect, it } from 'vitest';
import { loginSchema, registerSchema } from '../src/modules/auth/auth.schema';

describe('auth.schema', () => {
  describe('registerSchema', () => {
    it('valida y normaliza un registro correcto', () => {
      const parsed = registerSchema.parse({
        email: '  Usuario@Ejemplo.COM ',
        password: 'Password123!',
        displayName: '  Ana Pérez  ',
      });

      expect(parsed).toEqual({
        email: 'usuario@ejemplo.com',
        password: 'Password123!',
        displayName: 'Ana Pérez',
      });
    });

    it('rechaza contraseñas sin mayúscula, número o carácter especial', () => {
      const noUpper = registerSchema.safeParse({
        email: 'ana@ejemplo.com',
        password: 'password123!',
        displayName: 'Ana',
      });
      const noNumber = registerSchema.safeParse({
        email: 'ana@ejemplo.com',
        password: 'PasswordSinNumero!',
        displayName: 'Ana',
      });
      const noSpecial = registerSchema.safeParse({
        email: 'ana@ejemplo.com',
        password: 'Password123',
        displayName: 'Ana',
      });

      expect(noUpper.success).toBe(false);
      expect(noNumber.success).toBe(false);
      expect(noSpecial.success).toBe(false);
    });

    it('rechaza campos extra por .strict()', () => {
      const result = registerSchema.safeParse({
        email: 'ana@ejemplo.com',
        password: 'Password123!',
        displayName: 'Ana',
        role: 'admin',
      });

      expect(result.success).toBe(false);
    });
  });

  describe('loginSchema', () => {
    it('valida credenciales y normaliza el email', () => {
      const parsed = loginSchema.parse({
        email: ' TEST@Ejemplo.com ',
        password: 'secret',
      });

      expect(parsed).toEqual({
        email: 'test@ejemplo.com',
        password: 'secret',
      });
    });

    it('rechaza contraseña vacía', () => {
      const result = loginSchema.safeParse({
        email: 'test@ejemplo.com',
        password: '',
      });

      expect(result.success).toBe(false);
    });
  });
});
