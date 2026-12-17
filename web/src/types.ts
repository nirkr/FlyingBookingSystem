// Mirrors server/internal/booking/types.go.
export type SeatID = string;
export type SeatStatus = "AVAILABLE" | "HELD" | "BOOKED";
export type OrderStatus = "CREATED" | "SEATS_HELD" | "PAYING" | "CONFIRMED" | "PAYMENT_FAILED" | "EXPIRED" | "CANCELLED";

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

export const isFinal = (s: OrderStatus) => s === "CONFIRMED" || s === "PAYMENT_FAILED" || s === "EXPIRED" || s === "CANCELLED";

export const isEditable = (s: OrderStatus) => s === "CREATED" || s === "SEATS_HELD";

// Mirrors server/internal/api/trace.go.
export interface TraceEntry {
  at: string;
  kind: "info" | "ok" | "fail" | "wait";
  text: string;
}

export interface Trace {
  workflowId: string;
  entries: TraceEntry[];
  final: boolean;
}
