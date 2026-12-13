import type { ApiError, Flight, OrderState, SeatID } from "./types";

export class RequestError extends Error {
  constructor(readonly body: ApiError, readonly status: number) {
    super(body.error);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers: { "Content-Type": "application/json" } });
  const body = await res.json();
  if (!res.ok) throw new RequestError(body as ApiError, res.status);
  return body as T;
}

export const api = {
  flights: () => request<Flight[]>("/api/flights"),
  createOrder: (flightId: string) =>
    request<{ orderId: string }>("/api/orders", { method: "POST", body: JSON.stringify({ flightId }) }),
  holdSeats: (orderId: string, seats: SeatID[]) =>
    request<OrderState>(`/api/orders/${orderId}/seats`, { method: "PUT", body: JSON.stringify({ seats }) }),
  pay: (orderId: string, code: string) =>
    request<OrderState>(`/api/orders/${orderId}/pay`, { method: "POST", body: JSON.stringify({ code }) }),
  seatEventsUrl: (flightId: string) => `/api/flights/${flightId}/seats/events`,
  orderEventsUrl: (orderId: string) => `/api/orders/${orderId}/events`,
};
