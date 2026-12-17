import type { APIRequestContext } from "@playwright/test";
import { expect } from "../tests/kit";

// newOrder creates an order on the flight; holdSeconds shortens the 15 min hold (min 5 s).
export async function newOrder(request: APIRequestContext, flightId: string, holdSeconds?: number): Promise<string> {
  const res = await request.post("/api/orders", { data: { flightId, holdSeconds } });
  expect(res.status()).toBe(201);
  return (await res.json()).orderId;
}

export async function holdSeats(request: APIRequestContext, orderId: string, seats: string[]) {
  return request.put(`/api/orders/${orderId}/seats`, { data: { seats } });
}

export async function pay(request: APIRequestContext, orderId: string, code: unknown) {
  return request.post(`/api/orders/${orderId}/pay`, { data: { code } });
}

// traceTexts returns the order's final trace lines; the SSE stream closes once the workflow ends.
export async function traceTexts(request: APIRequestContext, orderId: string): Promise<string[]> {
  const body = await (await request.get(`/api/orders/${orderId}/trace`, { timeout: 30_000 })).text();
  const last = body.split("\n").filter((l) => l.startsWith("data: ")).at(-1);
  if (!last) throw new Error(`no trace frame for ${orderId}`);
  return (JSON.parse(last.slice(6)) as { entries: { text: string }[] }).entries.map((e) => e.text);
}
