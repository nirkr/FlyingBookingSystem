import type { Airport, ApiError, Flight, OrderState, SearchQuery, SeatID } from "./types";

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

const send = <T>(method: string, path: string, body: unknown) =>
  request<T>(path, { method, body: JSON.stringify(body) });

export const api = {
  airports: () => request<Airport[]>("/api/airports"),
  search: ({ from, to, dateFrom, dateTo }: SearchQuery) =>
    request<Flight[]>(`/api/flights?${new URLSearchParams({ from, to, dateFrom, dateTo })}`),
  createOrder: (flightId: string) => send<{ orderId: string }>("POST", "/api/orders", { flightId }),
  holdSeats: (orderId: string, seats: SeatID[]) => send<OrderState>("PUT", `/api/orders/${orderId}/seats`, { seats }),
  pay: (orderId: string, code: string) => send<OrderState>("POST", `/api/orders/${orderId}/pay`, { code }),
  seatEventsUrl: (flightId: string) => `/api/flights/${flightId}/seats/events`,
  orderEventsUrl: (orderId: string) => `/api/orders/${orderId}/events`,
};

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));
