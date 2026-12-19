import { demo, expect, freeSeats, orderState, randomFlight, seatStatus, test } from "../kit";

// 15 min in the spec; a few seconds here. Demo mode needs room for the banner pauses.
const HOLD = demo ? 16 : 8;
const CHANGE_AT = HOLD / 2;

test(`R-06 · Changing seats restarts the hold timer (15 min → ${HOLD} s)`, { annotation: { type: "checks", description: "Alice changes her seat halfway through the hold. She is still holding after the first deadline, and expires only at the new one." } }, async ({ open, request }) => {
  const flight = await randomFlight(request);
  const [first, second] = await freeSeats(request, flight.id, 2);
  const alice = await open("Alice");
  await alice.shortHold(HOLD);

  await alice.selectFlight(flight);
  await alice.pickSeats([first]);
  await alice.holdAndContinue();
  const firstDeadline = Date.now() + HOLD * 1000;
  await alice.step("Open the admin trace panel", () => alice.showTrace());
  await alice.step(`Let the countdown run down to ~0:0${CHANGE_AT}`, () =>
    expect.poll(() => alice.holdSecondsLeft(), { timeout: HOLD * 1000 }).toBeLessThanOrEqual(CHANGE_AT));

  await alice.step(`Back to Seats, change ${first} → ${second}`, async () => {
    await alice.stepperSeats().click();
    await alice.seat(second).click();
  });
  await alice.holdAndContinue();
  await alice.step(`Countdown is back near ${HOLD} s; trace shows a second seat update`, async () => {
    await expect.poll(() => alice.holdSecondsLeft()).toBeGreaterThan(CHANGE_AT);
    await expect(alice.traceLines().filter({ hasText: "Update UpdateSeats accepted" })).toHaveCount(2);
    expect(await seatStatus(request, flight.id, first)).toBe("AVAILABLE");
  });

  await alice.step("Original deadline passes; order still held", async () => {
    await alice.page.waitForTimeout(Math.max(0, firstDeadline - Date.now()) + 1500);
    await expect(alice.reviewHeading()).toBeVisible();
    await expect(alice.outcome("expired")).toHaveCount(0);
    expect((await orderState(request, alice.orderId!)).status).toBe("SEATS_HELD");
  });
  await alice.step("New deadline passes → EXPIRED", () => expect(alice.outcome("expired")).toBeVisible({ timeout: HOLD * 1000 }));
});
