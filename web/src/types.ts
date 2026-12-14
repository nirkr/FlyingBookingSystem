// Mirrors internal/booking/types.go and pricing.go.
export type SeatID = string;
export type SeatStatus = "AVAILABLE" | "HELD" | "BOOKED";
export type OrderStatus = "CREATED" | "SEATS_HELD" | "PAYING" | "CONFIRMED" | "PAYMENT_FAILED" | "EXPIRED";
export type BaggageID = "PERSONAL" | "CABIN" | "CHECKED";

export interface Airport {
  code: string;
  city: string;
}

export interface Flight {
  id: string;
  number: string;
  origin: string;
  destination: string;
  departsAt: string;
  arrivesAt: string;
  price: number;
  rows: number;
  columns: string[];
}

export interface BaggageOption {
  id: BaggageID;
  label: string;
  detail: string;
  price: number;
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
  fare: number;
  baggage: BaggageID;
  total: number;
  expiresAt?: string;
  failureReason?: string;
  confirmationCode?: string;
  version: number;
}

export interface SearchQuery {
  from: string;
  to: string;
  dateFrom: string;
  dateTo: string;
  passengers: number;
}

export interface ApiError {
  error: string;
  type?: string;
  taken?: SeatID[];
}

export const isFinal = (s: OrderStatus) => s === "CONFIRMED" || s === "PAYMENT_FAILED" || s === "EXPIRED";

export const isEditable = (s: OrderStatus) => s === "CREATED" || s === "SEATS_HELD";
