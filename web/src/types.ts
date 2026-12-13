// Mirrors internal/booking/types.go.
export type SeatID = string;
export type SeatStatus = "AVAILABLE" | "HELD" | "BOOKED";
export type OrderStatus = "CREATED" | "SEATS_HELD" | "PAYING" | "CONFIRMED" | "PAYMENT_FAILED" | "EXPIRED";

export interface Flight {
  id: string;
  number: string;
  origin: string;
  destination: string;
  departsAt: string;
  rows: number;
  columns: string[];
}

export interface SeatState {
  status: SeatStatus;
  orderId?: string;
}

export interface FlightState {
  flightId: string;
  seats: Record<SeatID, SeatState>;
  version: number;
}

export interface OrderState {
  orderId: string;
  flightId: string;
  status: OrderStatus;
  seats: SeatID[];
  expiresAt?: string;
  failureReason?: string;
  confirmationCode?: string;
  version: number;
}

export interface ApiError {
  error: string;
  type?: string;
  taken?: SeatID[];
}

export const isFinal = (s: OrderStatus) => s === "CONFIRMED" || s === "PAYMENT_FAILED" || s === "EXPIRED";
