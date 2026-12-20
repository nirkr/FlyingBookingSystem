// Seeds upcoming flights through the public API: scattered paid bookings plus a few live holds. Run: npm run seed.
const BASE = process.env.BASE_URL ?? "http://localhost:8080";
const DAYS = Number(process.env.SEED_DAYS ?? 7);
const CONCURRENCY = Number(process.env.SEED_CONCURRENCY ?? 12);
const RNG_SEED = "skyhold-seed-v1";
const PAY_CODE = "12345";
const MAX_PAY_TRIES = 4;

export const SEED_ROUTES = ["LHR", "CDG", "ATH", "JFK", "BKK"].map((to) => ({ from: "TLV", to }));
// BUSY: every day's first TLV→LHR flight is ~75% full with only two window seats left, to show a nearly full flight.
export const BUSY = { to: "LHR", dayOffset: 1, fill: 0.75, freeWindows: 2 };
const HALVES = [["A", "B", "C"], ["D", "E", "F"]];
const WINDOW_COLS = ["A", "F"];

export interface Flight { id: string; number: string; origin: string; destination: string; departsAt: string; rows: number; columns: string[] }
type SeatMap = Record<string, { status: "AVAILABLE" | "HELD" | "BOOKED"; orderId?: string }>;
interface Plan { flight: Flight; groups: string[][]; reserved: string[]; holds: number }
interface Result { flight: Flight; before: number; booked: number; held: number; orders: number; retries: number; skipped: boolean }

export const isoDay = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
export const isWindow = (seat: string) => WINDOW_COLS.includes(seat.slice(-1));

// api retries network errors (a restarting stack); HTTP statuses go back to the caller.
async function api<T>(method: string, path: string, body?: unknown, tries = 6): Promise<{ status: number; body: T }> {
  try {
    const res = await fetch(BASE + path, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: (await res.json()) as T };
  } catch (e) {
    if (tries <= 1) throw e;
    await sleep(1500);
    return api(method, path, body, tries - 1);
  }
}

export const seatMap = async (flightId: string) => (await api<{ seats: SeatMap }>("GET", `/api/flights/${flightId}/seats`)).body.seats;

// rng is mulberry32 keyed by the flight id, so every run plans the same seats.
function rng(key: string) {
  let h = 1779033703;
  for (const c of RNG_SEED + key) h = Math.imul(h ^ c.charCodeAt(0), 3432918353);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export async function seedFlightList(): Promise<Flight[]> {
  const lists = await Promise.all(SEED_ROUTES.flatMap(({ from, to }) => Array.from({ length: DAYS }, (_, i) => {
    const day = isoDay(i + 1);
    return api<Flight[]>("GET", `/api/flights?from=${from}&to=${to}&dateFrom=${day}&dateTo=${day}`).then((r) => r.body);
  })));
  return lists.flat();
}

const dayFlights = async (to: string, day: string) => (await api<Flight[]>("GET", `/api/flights?from=TLV&to=${to}&dateFrom=${day}&dateTo=${day}`)).body;

export async function busyFlight(): Promise<Flight> {
  return (await dayFlights(BUSY.to, isoDay(BUSY.dayOffset)))[0];
}

// busyIds: the first BUSY.to flight of each day. Fixed per flight, so a flight never changes plan as days pass.
async function busyIds(flights: Flight[]): Promise<Set<string>> {
  const days = [...new Set(flights.filter((f) => f.destination === BUSY.to).map((f) => f.departsAt.slice(0, 10)))];
  return new Set((await Promise.all(days.map((d) => dayFlights(BUSY.to, d)))).map((l) => l[0]?.id).filter(Boolean) as string[]);
}

// keepWindowsFree swaps reserved window seats that got booked for other free ones and keeps them out of the plan.
function keepWindowsFree(p: Plan, seats: SeatMap) {
  const free = (s: string) => seats[s]?.status === "AVAILABLE";
  const keep = p.reserved.filter(free);
  const spare = Object.keys(seats).filter((s) => isWindow(s) && free(s) && !keep.includes(s)).sort();
  p.reserved = [...keep, ...spare].slice(0, BUSY.freeWindows);
  p.groups = p.groups.map((g) => g.filter((s) => !p.reserved.includes(s))).filter((g) => g.length);
}

// plan picks parties of 1–4 seated together in one half-row until the flight's fill target is met.
function plan(flight: Flight, busy: boolean): Plan {
  const r = rng(flight.id);
  const total = flight.rows * flight.columns.length;
  const target = Math.round(total * (busy ? BUSY.fill : 0.15 + r() * 0.15));
  const windows = Array.from({ length: flight.rows }, (_, i) => WINDOW_COLS.map((c) => `${i + 1}${c}`)).flat();
  const reserved = busy ? [...windows].sort(() => r() - 0.5).slice(0, BUSY.freeWindows) : [];
  const used = new Set(reserved);
  const groups: string[][] = [];
  for (let n = 0; n < target && used.size < total; ) {
    const size = [1, 1, 2, 2, 2, 3, 4][Math.floor(r() * 7)];
    const half = HALVES[Math.floor(r() * 2)];
    const row = 1 + Math.floor(r() * flight.rows);
    const cols = r() < 0.5 ? half : [...half].reverse();
    const group = cols.map((c) => `${row}${c}`).filter((s) => !used.has(s)).slice(0, size);
    if (!group.length) continue;
    group.forEach((s) => used.add(s));
    groups.push(group);
    n += group.length;
  }
  if (busy) for (const w of windows) if (!used.has(w)) { used.add(w); groups.push([w]); }
  return { flight, groups, reserved, holds: 2 + Math.floor(r() * 3) };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function finalStatus(orderId: string): Promise<string> {
  for (let i = 0; i < 60; i++) {
    const { status } = (await api<{ status: string }>("GET", `/api/orders/${orderId}`)).body;
    if (!["CREATED", "SEATS_HELD", "PAYING"].includes(status)) return status;
    await sleep(500);
  }
  return "TIMEOUT";
}

// hold creates an order and holds what it can of seats; returns the order and the seats it got.
async function hold(flightId: string, seats: string[]): Promise<[string, string[]]> {
  const { orderId } = (await api<{ orderId: string }>("POST", "/api/orders", { flightId })).body;
  let want = seats;
  while (want.length) {
    const res = await api<{ taken?: string[] }>("PUT", `/api/orders/${orderId}/seats`, { seats: want });
    if (res.status === 200) break;
    if (res.status !== 409 || !res.body.taken?.length) throw new Error(`hold ${want} on ${flightId}: HTTP ${res.status}`);
    want = want.filter((s) => !res.body.taken!.includes(s));
  }
  return [orderId, want];
}

// book holds and pays for one party; a declined payment (all 3 gateway attempts) starts a fresh order.
async function book(flightId: string, seats: string[]): Promise<{ booked: number; retries: number }> {
  for (let attempt = 0; attempt < MAX_PAY_TRIES; attempt++) {
    const [orderId, got] = await hold(flightId, seats);
    if (!got.length) return { booked: 0, retries: attempt };
    const pay = await api("POST", `/api/orders/${orderId}/pay`, { code: PAY_CODE });
    // 409 after a network retry means the first attempt got through.
    if (pay.status !== 202 && pay.status !== 409) throw new Error(`pay ${orderId}: HTTP ${pay.status}`);
    const status = await finalStatus(orderId);
    if (status === "CONFIRMED") return { booked: got.length, retries: attempt };
    if (status !== "PAYMENT_FAILED") throw new Error(`order ${orderId} ended ${status}`);
    seats = got;
  }
  throw new Error(`${flightId} ${seats}: payment declined ${MAX_PAY_TRIES} times`);
}

// pool runs tasks with at most CONCURRENCY in flight.
async function pool(tasks: (() => Promise<void>)[]) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, tasks.length) }, async () => {
    while (next < tasks.length) await tasks[next++]();
  }));
}

const count = (seats: SeatMap, status: string) => Object.values(seats).filter((s) => s.status === status).length;

// seedFlights books each flight's missing planned seats and tops its live holds back up; reruns only fill gaps.
export async function seedFlights(flights: Flight[]): Promise<Result[]> {
  const busy = await busyIds(flights);
  const errors: string[] = [];
  const results = await Promise.all(flights.map(async (flight) => {
    const p = plan(flight, busy.has(flight.id));
    const seats = await seatMap(flight.id);
    if (busy.has(flight.id)) keepWindowsFree(p, seats);
    const groups = p.groups.map((g) => g.filter((s) => seats[s]?.status === "AVAILABLE")).filter((g) => g.length);
    const blocked = new Set([...p.groups.flat(), ...p.reserved]);
    const r = rng(`${flight.id}#holds`);
    const spare = Object.keys(seats).filter((s) => seats[s].status === "AVAILABLE" && !blocked.has(s)).sort(() => r() - 0.5);
    const holds = spare.slice(0, Math.max(0, p.holds - count(seats, "HELD")));
    return { p, groups, holds, before: count(seats, "BOOKED") };
  }));
  const out = new Map<string, Result>(results.map(({ p, groups, holds, before }) =>
    [p.flight.id, { flight: p.flight, before, booked: 0, held: 0, orders: 0, retries: 0, skipped: !groups.length }]));
  const tasks = results.flatMap(({ p, groups, holds }) => {
    const res = out.get(p.flight.id)!;
    return [
      ...groups.map((g) => async () => {
        const { booked, retries } = await book(p.flight.id, g);
        res.booked += booked; res.retries += retries; res.orders++;
      }),
      ...holds.map((s) => async () => { res.held += (await hold(p.flight.id, [s]))[1].length; res.orders++; }),
    ];
  });
  await pool(tasks.map((task) => () => task().catch((e: Error) => { errors.push(e.message); })));
  if (errors.length) console.error(`${errors.length} parties failed (rerun to fill the gaps):\n  ${errors.slice(0, 5).join("\n  ")}`);
  return [...out.values()];
}

async function main() {
  const t0 = Date.now();
  const flights = await seedFlightList();
  console.log(`Seeding ${flights.length} flights (${SEED_ROUTES.map((r) => `${r.from}→${r.to}`).join(", ")}; next ${DAYS} days) at ${BASE}, ${CONCURRENCY} at a time…`);
  const results = await seedFlights(flights);
  const busy = await busyFlight();
  for (const r of results) {
    const seats = await seatMap(r.flight.id);
    const total = Object.keys(seats).length;
    const booked = count(seats, "BOOKED");
    const tag = r.flight.id === busy.id ? "  busy: window seats left " + Object.keys(seats).filter((s) => isWindow(s) && seats[s].status === "AVAILABLE").join(",") : "";
    console.log(`${r.flight.id.padEnd(15)} ${r.flight.departsAt.slice(0, 16)} ${r.flight.destination}  booked ${String(booked).padStart(3)}/${total} (${Math.round((100 * booked) / total)}%)  held ${count(seats, "HELD")}  ${r.skipped ? "already seeded" : `+${r.booked} booked`} +${r.held} held, ${r.orders} orders, ${r.retries} declined${tag}`);
  }
  const sum = (k: "booked" | "held" | "orders" | "retries") => results.reduce((n, r) => n + r[k], 0);
  console.log(`Done in ${((Date.now() - t0) / 1000).toFixed(1)} s: ${sum("booked")} seats booked, ${sum("held")} held, ${sum("orders")} orders, ${sum("retries")} declined payments retried, ${results.filter((r) => r.skipped).length}/${results.length} flights already seeded.`);
}

// argv check, not import.meta: Playwright loads this file as CommonJS.
if (process.argv[1]?.endsWith("seed.mts")) main().catch((e) => { console.error(e); process.exit(1); });
