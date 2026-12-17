import { demo, expect, freeSeats, orderState, randomFlight, seatStatus, test } from "../tests/kit";
import { traceTexts } from "./api";

test("R-03 · 10-second timeout: 99999 hangs, each attempt cut at 3 s, gives up at 10 s → PAYMENT_FAILED", async ({ open, request }) => {
  const flight = await randomFlight(request);
  const [seat] = await freeSeats(request, flight.id, 1);
  const alice = await open("Alice");

  await alice.selectFlight(flight);
  await alice.pickSeats([seat]);
  await alice.holdAndContinue();
  await alice.step("Open the admin trace panel", () => alice.showTrace());
  await alice.toPayment();
  const t0 = Date.now();
  await alice.pay("99999");
  await alice.step("Gateway hangs; hold paused while paying", () =>
    expect(alice.page.getByText(/processing payment|hold paused/i).first()).toBeVisible());

  const lines = alice.traceLines();
  for (const n of [1, 2]) {
    await alice.step(`Trace: attempt ${n} timed out at 3 s (StartToClose)`, () =>
      expect(lines.filter({ hasText: `ValidatePaymentCode attempt ${n} failed: timed out (StartToClose)` })).toHaveCount(1, { timeout: 15_000 }));
  }
  await alice.step("Trace: gave up after attempt 3 (ScheduleToClose, the 10 s budget)", () =>
    expect(lines.filter({ hasText: "ValidatePaymentCode gave up after attempt 3: timed out (ScheduleToClose)" })).toHaveCount(1, { timeout: 15_000 }));
  await expect(alice.outcome("failed")).toBeVisible();
  const took = (Date.now() - t0) / 1000;
  await alice.step(`Payment failed ${took.toFixed(1)} s after Pay (budget 10 s)`);
  expect(took).toBeGreaterThan(9);
  expect(took).toBeLessThan(demo ? 14 : 12);

  await alice.step("Server clock: attempts start ~3.5 s apart (3 s cut + 0.5 s backoff), 10 s in total", async () => {
    const entries = await alice.traceEntries();
    const at = (re: RegExp) => entries.find((e) => re.test(e.text))!.ms;
    const starts = [1, 2, 3].map((n) => at(new RegExp(`ValidatePaymentCode attempt ${n} running`)));
    for (const gap of [starts[1] - starts[0], starts[2] - starts[1]]) {
      expect(gap).toBeGreaterThan(3000);
      expect(gap).toBeLessThan(4200);
    }
    const total = at(/ValidatePaymentCode gave up/) - starts[0];
    expect(total).toBeGreaterThan(9500);
    expect(total).toBeLessThan(10_800);
  });
  expect((await traceTexts(request, alice.orderId!)).filter((t) => t.startsWith("ValidatePaymentCode"))).toEqual([
    "ValidatePaymentCode gave up after attempt 3: timed out (ScheduleToClose)",
  ]);
  expect((await orderState(request, alice.orderId!)).status).toBe("PAYMENT_FAILED");
  expect(await seatStatus(request, flight.id, seat)).toBe("AVAILABLE");
});
