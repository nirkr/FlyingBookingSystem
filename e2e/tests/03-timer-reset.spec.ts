import { expect, freeSeats, randomFlight, test } from "./kit";

const HOLD = 20;

test(`E2E-03 · Seat change resets the hold timer (${HOLD} s hold injected)`, async ({ open, request }) => {
  const flight = await randomFlight(request);
  const [first, second] = await freeSeats(request, flight.id, 2);
  const alice = await open("Alice");
  await alice.shortHold(HOLD);

  await alice.selectFlight(flight);
  await alice.pickSeats([first]);
  await alice.holdAndContinue();
  const firstDeadline = Date.now() + HOLD * 1000;
  await alice.step(`Countdown starts at ~0:${HOLD}`, async () => expect(await alice.holdSecondsLeft()).toBeGreaterThanOrEqual(HOLD - 3));
  await alice.step("Let the timer run down to ~0:10", () =>
    expect.poll(() => alice.holdSecondsLeft(), { timeout: HOLD * 1000 }).toBeLessThanOrEqual(10));

  await alice.step(`Back to Seats, change ${first} → ${second}`, async () => {
    await alice.page.getByRole("button", { name: /seats$/i }).click();
    await alice.seat(second).click();
  });
  await alice.holdAndContinue();
  await alice.step(`Countdown is back at ~0:${HOLD}`, () => expect.poll(() => alice.holdSecondsLeft()).toBeGreaterThanOrEqual(HOLD - 3));

  await alice.step("Original deadline passes; order still held", async () => {
    await alice.page.waitForTimeout(Math.max(0, firstDeadline - Date.now()) + 3000);
    await expect(alice.reviewHeading()).toBeVisible();
    await expect(alice.outcome("expired")).toHaveCount(0);
  });
  await alice.step("New deadline passes → EXPIRED", () => expect(alice.outcome("expired")).toBeVisible({ timeout: HOLD * 1000 }));
});
