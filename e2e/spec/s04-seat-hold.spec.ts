import { demo, expect, freeSeats, orderState, randomFlight, seatStatus, test } from "../kit";
import { pay } from "./api";

// 15 min in the spec; a few seconds here. Demo mode needs room for the banner pauses.
const HOLD = demo ? 16 : 8;
const CHANGE_AT = HOLD / 2;

test(`S-04 · Seat hold: a seat change restarts it; when it runs out the seat frees (15 min → ${HOLD} s)`, { annotation: { type: "checks", description: "Alice holds a seat; Bob watches the same flight\nHalfway, Alice changes seat: the timer restarts\nStill held past the first deadline\nNew deadline → EXPIRED; the seat frees live and Bob takes it" } }, async ({ open, request }) => {
  const flight = await randomFlight(request);
  const [first, second] = await freeSeats(request, flight.id, 2);
  const alice = await open("Alice", "left");
  const bob = await open("Bob", "right");
  await alice.shortHold(HOLD);

  await Promise.all([alice.selectFlight(flight), bob.selectFlight(flight)]);
  await alice.pickSeats([first]);
  await alice.holdAndContinue();
  const firstDeadline = Date.now() + HOLD * 1000;
  await alice.step("Open the admin trace panel", () => alice.showTrace());
  await bob.step(`Sees ${first} on hold, can't pick it`, () => expect(bob.seat(first)).toBeDisabled());

  await alice.step(`Let the countdown run down to ~0:0${CHANGE_AT}`, () =>
    expect.poll(() => alice.holdSecondsLeft(), { timeout: HOLD * 1000 }).toBeLessThanOrEqual(CHANGE_AT));
  await alice.step(`Back to Seats, change ${first} → ${second}`, async () => {
    // In a half-width window the open trace would cover the Continue button.
    await alice.collapseTrace();
    await alice.stepperSeats().click();
    await alice.fitSeatStep();
    await alice.seat(second).click();
  });
  await alice.holdAndContinue();
  await alice.step(`Countdown is back near ${HOLD} s; trace shows a second seat update`, async () => {
    await expect.poll(() => alice.holdSecondsLeft()).toBeGreaterThan(CHANGE_AT);
    await alice.expandTrace();
    await expect(alice.traceLines().filter({ hasText: "Update UpdateSeats accepted" })).toHaveCount(2);
  });
  await bob.step(`Live: ${first} is free again, ${second} is on hold`, async () => {
    await expect(bob.seat(first)).toBeEnabled();
    await expect(bob.seat(second)).toBeDisabled();
  });

  await alice.step("The first deadline passes; still held", async () => {
    await alice.page.waitForTimeout(Math.max(0, firstDeadline - Date.now()) + 1500);
    await expect(alice.reviewHeading()).toBeVisible();
    expect((await orderState(request, alice.orderId!)).status).toBe("SEATS_HELD");
  });
  await alice.step("The new deadline passes → EXPIRED; trace: hold timer fired", async () => {
    await expect(alice.outcome("expired")).toBeVisible({ timeout: HOLD * 1000 });
    await expect(alice.traceLines().filter({ hasText: "Hold timer fired" }).first()).toBeVisible();
  });
  await alice.seatsReleased();
  await bob.step(`${second} frees up live, no reload`, () => expect(bob.seat(second)).toBeEnabled());
  expect(await seatStatus(request, flight.id, second)).toBe("AVAILABLE");
  await alice.step("Too late: paying the expired order → 410", async () => {
    expect((await pay(request, alice.orderId!, "12345")).status()).toBe(410);
  });
  await bob.pickSeats([second]);
  await bob.holdAndContinue();
  expect((await orderState(request, bob.orderId!)).seats).toEqual([second]);
});
