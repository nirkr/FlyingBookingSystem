import type { APIRequestContext } from "@playwright/test";
import { expect, type Flight } from "../kit";
import { BUSY, isWindow, isoDay, SEED_ROUTES, type Flight as SeedFlight } from "../seed.mts";

type Seats = Record<string, { status: string }>;

const pick = <T>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];

export async function seats(request: APIRequestContext, flightId: string): Promise<Seats> {
  return (await (await request.get(`/api/flights/${flightId}/seats`)).json()).seats;
}

async function search(request: APIRequestContext, to: string, day: string): Promise<SeedFlight[]> {
  const res = await request.get(`/api/flights?from=TLV&to=${to}&dateFrom=${day}&dateTo=${day}`);
  expect(res.ok()).toBeTruthy();
  return res.json();
}

// seededFlight picks a random flight from the seeded window (days 2–7), never a busy one (first BUSY.to flight of a day).
export async function seededFlight(request: APIRequestContext): Promise<Flight> {
  const to = pick(SEED_ROUTES).to;
  const list = await search(request, to, isoDay(2 + Math.floor(Math.random() * 6)));
  return pick(to === BUSY.to ? list.slice(1) : list);
}

// busyFlight is the first busy flight (days 1–7) that still has two free window seats; seeding keeps them free.
export async function busyFlight(request: APIRequestContext): Promise<SeedFlight> {
  for (let d = BUSY.dayOffset; d <= 7; d++) {
    const [flight] = await search(request, BUSY.to, isoDay(d));
    if (flight && (await freeWindowSeats(request, flight.id)).length >= BUSY.freeWindows) return flight;
  }
  throw new Error("no busy flight with two free window seats in the next 7 days");
}

export async function freeWindowSeats(request: APIRequestContext, flightId: string): Promise<string[]> {
  const map = await seats(request, flightId);
  return Object.keys(map).filter((s) => isWindow(s) && map[s].status === "AVAILABLE").sort((a, b) => parseInt(a) - parseInt(b));
}

// seatsTogether finds n free seats side by side in one half-row (ABC or DEF).
export async function seatsTogether(request: APIRequestContext, flightId: string, n: number): Promise<string[]> {
  const map = await seats(request, flightId);
  const rows = [...new Set(Object.keys(map).map((s) => parseInt(s)))].sort(() => Math.random() - 0.5);
  for (const row of rows) for (const half of [["A", "B", "C"], ["D", "E", "F"]]) for (let i = 0; i + n <= half.length; i++) {
    const run = half.slice(i, i + n).map((c) => `${row}${c}`);
    if (run.every((s) => map[s]?.status === "AVAILABLE")) return run;
  }
  throw new Error(`no ${n} seats together on ${flightId}`);
}
