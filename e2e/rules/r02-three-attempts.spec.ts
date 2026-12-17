import { expect, freeSeats, orderState, randomFlight, seatStatus, test } from "../tests/kit";
import { traceTexts } from "./api";

test("R-02 · 3 retry attempts: 00000 is declined 3 times → PAYMENT_FAILED, seat released", async ({ open, request }) => {
  const flight = await randomFlight(request);
  const [seat] = await freeSeats(request, flight.id, 1);
  const alice = await open("Alice");

  await alice.selectFlight(flight);
  await alice.pickSeats([seat]);
  await alice.holdAndContinue();
  await alice.step("Open the admin trace panel", () => alice.showTrace());
  await alice.toPayment();
  await alice.pay("00000");

  const lines = alice.traceLines();
  for (const n of [1, 2]) {
    await alice.step(`Trace: attempt ${n} declined, retrying`, () =>
      expect(lines.filter({ hasText: `ValidatePaymentCode attempt ${n} failed: payment gateway declined the code` })).toHaveCount(1));
  }
  await alice.step("Trace: attempt 3 declined → failed for good", () =>
    expect(lines.filter({ hasText: "ValidatePaymentCode failed for good (attempt 3)" })).toHaveCount(1));
  await alice.step("Payment failed, mentioning 3 attempts", async () => {
    await expect(alice.outcome("failed")).toBeVisible();
    await expect(alice.page.getByText(/3 attempts/i)).toBeVisible();
  });
  await alice.step(`Exactly 3 attempts; order PAYMENT_FAILED; ${seat} AVAILABLE`, async () => {
    const running = (await lines.allInnerTexts()).filter((t) => /ValidatePaymentCode attempt \d+ running/.test(t));
    expect(running.map((t) => t.match(/attempt (\d+)/)![1])).toEqual(["1", "2", "3"]);
    const trace = await traceTexts(request, alice.orderId!);
    expect(trace.filter((t) => t.startsWith("ValidatePaymentCode"))).toEqual(["ValidatePaymentCode failed for good (attempt 3): payment gateway declined the code"]);
    expect(trace.some((t) => t.startsWith("FlightReleaseSeats succeeded"))).toBe(true);
    expect((await orderState(request, alice.orderId!)).status).toBe("PAYMENT_FAILED");
    expect(await seatStatus(request, flight.id, seat)).toBe("AVAILABLE");
  });
});
