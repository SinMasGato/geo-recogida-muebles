import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthScreen } from './AuthScreen';

const mockLogin = vi.fn().mockResolvedValue(undefined);
const mockRegister = vi.fn().mockResolvedValue(undefined);

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    login: mockLogin,
    register: mockRegister,
  }),
}));

describe('AuthScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('renderiza el formulario de login y envía credenciales', async () => {
    render(<AuthScreen locale="es" onLocaleChange={vi.fn()} />);

    const emailInput = screen.getByLabelText(/correo|email/i);
    const passwordInput = screen.getByLabelText(/contraseña|password/i);

    fireEvent.change(emailInput, { target: { value: '  user@ejemplo.com ' } });
    fireEvent.change(passwordInput, { target: { value: 'Password123' } });

    const submitButton = screen.getByRole('button', { name: /entrar|iniciar/i });
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith('user@ejemplo.com', 'Password123');
    });
  });

  it('bloquea el registro si la contraseña no tiene carácter especial', async () => {
    render(<AuthScreen locale="es" onLocaleChange={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /regístrate/i }));

    fireEvent.change(screen.getByLabelText(/nombre/i), { target: { value: 'Ana' } });
    fireEvent.change(screen.getByLabelText(/correo|email/i), {
      target: { value: 'ana@ejemplo.com' },
    });
    fireEvent.change(screen.getByLabelText(/contraseña|password/i), {
      target: { value: 'Password123' },
    });

    fireEvent.click(screen.getByRole('button', { name: /registrarme/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/especial/i);
    });
    expect(mockRegister).not.toHaveBeenCalled();
  });
});
