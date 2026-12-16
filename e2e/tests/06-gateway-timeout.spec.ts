import { demo, expect, freeSeats, randomFlight, test } from "./kit";

test("E2E-06 · Gateway timeout (99999): gives up inside the 10 s payment budget", async ({ open, request }) => {
  const flight = await randomFlight(request);
  const [seat] = await freeSeats(request, flight.id, 1);
  const alice = await open("Alice");

  await alice.selectFlight(flight);
  await alice.pickSeats([seat]);
  await alice.holdAndContinue();
  await alice.toPayment();
  const t0 = Date.now();
  await alice.pay("99999");
  await alice.step("Gateway hangs; hold paused while paying", () =>
    expect(alice.page.getByText(/processing payment|hold paused/i).first()).toBeVisible());
  await alice.step("Budget runs out → PAYMENT_FAILED", () => expect(alice.outcome("failed")).toBeVisible({ timeout: 20_000 }));
  const took = (Date.now() - t0) / 1000;
  await alice.step(`Failed after ${took.toFixed(1)} s`);
  expect(took).toBeGreaterThan(7);
  expect(took).toBeLessThan(demo ? 18 : 15);
});
