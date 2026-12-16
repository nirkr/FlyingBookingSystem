import type { Airport, ApiError, Flight, FlightState, OrderState, SearchQuery, SeatID } from "./types";

export class RequestError extends Error {
  constructor(readonly body: ApiError, readonly status: number) {
    super(body.error);
  }
}

// http never throws on a status, so callers like the Lab can check 409s; request throws for app code.
export async function http<T>(method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
  const res = await fetch(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await http<T | ApiError>(method, path, body);
  if (res.status >= 400) throw new RequestError(res.body as ApiError, res.status);
  return res.body as T;
}

// Order endpoints, shared with the Lab's raw http() calls.
export const orderPaths = {
  create: "/api/orders",
  seats: (orderId: string) => `/api/orders/${orderId}/seats`,
  pay: (orderId: string) => `/api/orders/${orderId}/pay`,
};

export const api = {
  airports: () => request<Airport[]>("GET", "/api/airports"),
  search: ({ from, to, dateFrom, dateTo }: SearchQuery) =>
    request<Flight[]>("GET", `/api/flights?${new URLSearchParams({ from, to, dateFrom, dateTo })}`),
  seatMap: (flightId: string) => request<FlightState>("GET", `/api/flights/${flightId}/seats`),
  order: (orderId: string) => request<OrderState>("GET", `/api/orders/${orderId}`),
  createOrder: (flightId: string) => request<{ orderId: string }>("POST", orderPaths.create, { flightId }),
  holdSeats: (orderId: string, seats: SeatID[]) => request<OrderState>("PUT", orderPaths.seats(orderId), { seats }),
  pay: (orderId: string, code: string) => request<OrderState>("POST", orderPaths.pay(orderId), { code }),
  seatEventsUrl: (flightId: string) => `/api/flights/${flightId}/seats/events`,
  orderEventsUrl: (orderId: string) => `/api/orders/${orderId}/events`,
};

export const parseEvent = <T>(e: Event) => JSON.parse((e as MessageEvent).data) as T;

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));
