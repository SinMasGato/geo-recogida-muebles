export type UserRole = 'user' | 'admin';

export interface User {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  createdAt?: string;
}

export type PinCategory =
  | 'sofa'
  | 'silla'
  | 'mesa'
  | 'armario'
  | 'cama'
  | 'estanteria'
  | 'electrodomestico'
  | 'decoracion'
  | 'otros';

export type PinPickupMode = 'calle' | 'domicilio';
export type TransportSize = 'a_pie' | 'coche' | 'furgoneta' | 'dos_personas';

export interface HomeLogistics {
  floorNumber: number | null;
  hasElevator: boolean;
  isDisassembled: boolean;
  needsHelpCarrying: boolean;
  transportSize: TransportSize;
  widthCm: number | null;
  heightCm: number | null;
  depthCm: number | null;
  dimensionsApprox: string | null;
  weightApproxKg: number | null;
  timeSlots: string | null;
}

export type PinStatus = 'disponible' | 'reservado' | 'recogido' | 'expirado';

export interface PinSummary {
  id: string;
  title: string;
  category: PinCategory;
  pickupMode: PinPickupMode;
  status: PinStatus;
  lat: number;
  lng: number;
  isLocationApproximate: boolean;
  photoUrl: string | null;
  distanceMeters: number | null;
  createdBy: string;
  reservedBy: string | null;
  reservationExpiresAt: string | null;
  expiresAt: string;
  createdAt: string;
}

export interface PinDetail extends PinSummary {
  description: string | null;
  reservedAt: string | null;
  collectedAt: string | null;
  creatorName: string;
  homeLogistics: HomeLogistics | null;
}