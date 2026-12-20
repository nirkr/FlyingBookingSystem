import { expect, freeSeats, randomFlight, test } from "../kit";
import { holdSeats, newOrder, pay, traceTexts } from "./api";

const FLIGHTS = 8;
const PER_FLIGHT = 5;
const ORDERS = FLIGHTS * PER_FLIGHT;
// In flight at once: enough to finish fast, few enough not to starve the browser tests running beside it.
const CONCURRENCY = 10;

// pool maps xs with at most n calls running at a time.
async function pool<T, R>(xs: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < xs.length) {
      const i = next++;
      out[i] = await fn(xs[i]);
    }
  }));
  return out;
}

// Declines per order, read from history: succeeded on attempt N → N-1 declines; failed for good → 3.
function declines(trace: string[]): { attempts: number; declines: number; ok: boolean } {
  for (const t of trace) {
    const ok = t.match(/^ValidatePaymentCode succeeded \(attempt (\d)\)/);
    if (ok) return { attempts: Number(ok[1]), declines: Number(ok[1]) - 1, ok: true };
    if (/^ValidatePaymentCode failed for good \(attempt 3\)/.test(t)) return { attempts: 3, declines: 3, ok: false };
  }
  throw new Error(`no ValidatePaymentCode outcome in trace: ${trace.join(" | ")}`);
}

test(`S-05 · Payment gateway: declines about 15% of attempts`, { annotation: { type: "checks", description: "40 payments with 12345, through the API\nDeclined attempts counted from each history\nDecline rate within 2–35%" } }, async ({ open, request }) => {
  // No UI to drive: this window shows the running count.
  const monitor = await open("Gateway monitor");
  // Spread over flights: each FlightWorkflow applies its seat updates one at a time.
  const flights = await Promise.all(Array.from({ length: FLIGHTS }, () => randomFlight(request)));
  const slots = (await Promise.all(flights.map(async (f) => (await freeSeats(request, f.id, PER_FLIGHT)).map((seat) => ({ flightId: f.id, seat })))))
    .flat().filter((s, i, all) => all.findIndex((o) => o.flightId === s.flightId && o.seat === s.seat) === i);

  let done = 0, tried = 0, refused = 0;
  await monitor.banner(`Paying ${slots.length} orders with 12345, ${CONCURRENCY} at a time`);
  const results = await pool(slots, CONCURRENCY, async ({ flightId, seat }) => {
    const order = await newOrder(request, flightId);
    expect((await holdSeats(request, order, [seat])).status()).toBe(200);
    expect((await pay(request, order, "12345")).status()).toBe(202);
    const r = declines(await traceTexts(request, order));
    const { status } = await (await request.get(`/api/orders/${order}`)).json();
    expect(status).toBe(r.ok ? "CONFIRMED" : "PAYMENT_FAILED");
    done++; tried += r.attempts; refused += r.declines;
    if (done % 5 === 0) await monitor.banner(`${done}/${slots.length} paid · ${refused} of ${tried} attempts declined (${((100 * refused) / tried).toFixed(1)}%)`);
    return r;
  });

  const attempts = results.reduce((n, r) => n + r.attempts, 0);
  const declined = results.reduce((n, r) => n + r.declines, 0);
  const failed = results.filter((r) => !r.ok).length;
  const rate = declined / attempts;
  const summary = `${declined}/${attempts} attempts declined = ${(rate * 100).toFixed(1)}% (spec 15%); ${results.length - failed} CONFIRMED, ${failed} PAYMENT_FAILED`;
  console.log(`S-05 observed: ${summary}`);
  await monitor.step(`Result: ${summary}`);
  test.info().annotations.push({ type: "observed decline rate", description: summary });
  expect(rate).toBeGreaterThanOrEqual(0.02);
  expect(rate).toBeLessThanOrEqual(0.35);
});
