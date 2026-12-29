import { demo, expect, freeSeats, orderState, randomFlight, seatStatus, test } from "../kit";
import { holdSeats, traceTexts } from "./api";

// Short hold, so its deadline falls inside the 10 s payment: paying must freeze the hold.
const HOLD = demo ? 18 : 9;
// Pay with this much hold left: under 10 s so it runs out mid-payment; more in demo for the slow typing.
const PAY_AT_LEFT = demo ? 8 : 5;

test("S-03 · Payment timeout: gives up after 10 seconds in total", { annotation: { type: "checks", description: "Code 99999 hangs the gateway\nEach attempt cut at 3 s\nGives up at ~10 s, seat freed\nMid-payment: no seat change, no cancel, no expiry" } }, async ({ open, request }) => {
  const flight = await randomFlight(request);
  const [seat] = await freeSeats(request, flight.id, 1);
  const alice = await open("Alice");
  await alice.openAtPayment(request, flight, seat, HOLD);
  await alice.step(`Wait until the ${HOLD} s hold has ${PAY_AT_LEFT} s left, so it runs out mid-payment`, () =>
    expect.poll(() => alice.holdSecondsLeft(), { timeout: HOLD * 1000 }).toBeLessThanOrEqual(PAY_AT_LEFT));
  await alice.stopwatch("Payment clock, from the Pay click", 10, "ValidatePaymentCode attempt 1 running", [
    ["attempt 1 failed: timed out", "Attempt 1 cut (3 s limit)"],
    ["attempt 2 failed: timed out", "Attempt 2 cut (3 s limit)"],
    ["gave up after attempt 3", "Gave up (10 s budget)"],
  ]);
  await alice.pay("99999");
  // Clock from the Pay click to the failed screen, measured beside the steps below so their demo pauses don't count.
  const t0 = Date.now();
  const failedAt = alice.outcome("failed").waitFor({ timeout: 20_000 }).then(() => Date.now());
  await alice.step("Gateway hangs; hold paused while paying", () =>
    expect(alice.page.getByText(/processing payment|hold paused/i).first()).toBeVisible());
  await alice.step("Mid-payment: changing seats or cancelling is rejected (409, order is PAYING)", async () => {
    for (const res of [await holdSeats(request, alice.orderId!, [seat]), await request.post(`/api/orders/${alice.orderId}/cancel`)]) {
      expect(res.status()).toBe(409);
      expect((await res.json()).error).toBe("order is PAYING");
    }
  });

  const lines = alice.traceLines();
  for (const n of [1, 2]) {
    await alice.step(`Trace: attempt ${n} timed out at 3 s (StartToClose)`, () =>
      expect(lines.filter({ hasText: `ValidatePaymentCode attempt ${n} failed: timed out (StartToClose)` })).toHaveCount(1, { timeout: 15_000 }));
  }
  await alice.step("Trace: gave up after attempt 3 (ScheduleToClose, the 10 s budget)", () =>
    expect(lines.filter({ hasText: "ValidatePaymentCode gave up after attempt 3: timed out (ScheduleToClose)" })).toHaveCount(1, { timeout: 15_000 }));
  const took = ((await failedAt) - t0) / 1000;
  await alice.step(`Payment failed ${took.toFixed(1)} s after Pay (budget 10 s)`);
  expect(took).toBeGreaterThan(9);
  expect(took).toBeLessThan(12);
  await alice.seatsReleased();

  await alice.step("Server clock: attempts start ~3.5 s apart (3 s cut + 0.5 s backoff), 10 s in total", async () => {
    const entries = await alice.traceEntries();
    const at = (re: RegExp) => entries.find((e) => re.test(e.text))!.ms;
    const starts = [1, 2, 3].map((n) => at(new RegExp(`ValidatePaymentCode attempt ${n} running`)));
    for (const gap of [starts[1] - starts[0], starts[2] - starts[1]]) {
      expect(gap).toBeGreaterThan(3000);
      // Scheduling latency under parallel load (S-07 runs alongside) can add a few hundred ms.
      expect(gap).toBeLessThan(4500);
    }
    const total = at(/ValidatePaymentCode gave up/) - starts[0];
    expect(total).toBeGreaterThan(9500);
    expect(total).toBeLessThan(10_800);
  });
  const trace = await traceTexts(request, alice.orderId!);
  expect(trace.filter((t) => t.startsWith("ValidatePaymentCode"))).toEqual([
    "ValidatePaymentCode gave up after attempt 3: timed out (ScheduleToClose)",
  ]);
  await alice.step("Hold deadline passed during payment, yet no expiry: the outcome is the payment's", async () =>
    expect(trace.filter((t) => t.startsWith("Hold timer fired"))).toEqual([]));
  expect((await orderState(request, alice.orderId!)).status).toBe("PAYMENT_FAILED");
  expect(await seatStatus(request, flight.id, seat)).toBe("AVAILABLE");
});
