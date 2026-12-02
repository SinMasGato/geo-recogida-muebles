import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PinSummary } from '../types/api';
import { MyPinsPanel } from './MyPinsPanel';

function makePin(overrides: Partial<PinSummary> & Pick<PinSummary, 'id' | 'title'>): PinSummary {
  return {
    category: 'sofa',
    pickupMode: 'calle',
    status: 'disponible',
    lat: 41.38,
    lng: 2.17,
    isLocationApproximate: false,
    photoUrl: null,
    distanceMeters: null,
    createdBy: 'user-1',
    reservedBy: null,
    reservationExpiresAt: null,
    expiresAt: '2026-12-31T00:00:00.000Z',
    createdAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

const published = [makePin({ id: 'p1', title: 'Sofá de prueba' })];
const reserved = [
  makePin({ id: 'p2', title: 'Reserva de prueba', status: 'reservado', reservedBy: 'user-1' }),
];

describe('MyPinsPanel', () => {
  afterEach(() => {
    cleanup();
  });

  it('muestra las publicaciones y abre el detalle del pin elegido', () => {
    const onSelect = vi.fn();
    render(
      <MyPinsPanel
        locale="es"
        filter="published"
        published={published}
        reserved={reserved}
        loading={false}
        error={false}
        onFilterChange={vi.fn()}
        onSelect={onSelect}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText('Sofá de prueba')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /sofá de prueba/i }));
    expect(onSelect).toHaveBeenCalledWith(published[0]);
  });

  it('permite cambiar a la pestaña de reservas', () => {
    const onFilterChange = vi.fn();
    render(
      <MyPinsPanel
        locale="es"
        filter="published"
        published={published}
        reserved={reserved}
        loading={false}
        error={false}
        onFilterChange={onFilterChange}
        onSelect={vi.fn()}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('tab', { name: /mis reservas/i }));
    expect(onFilterChange).toHaveBeenCalledWith('reserved');
  });
});
