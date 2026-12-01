import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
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
});
