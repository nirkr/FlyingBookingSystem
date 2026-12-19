import { expect, orderState, test, type Traveller } from "../kit";
import { seedFlights } from "../seed.mts";
import { busyFlight, freeWindowSeats } from "./helpers";

// Short holds so the two window seats free up again soon after the test.
const HOLD = 30;

test("J2 · Two travellers race for the last window seats", { annotation: { type: "checks", description: "Two windows on an almost full flight click the same window seat at the same moment. One gets it; the other sees “just taken” live and takes the last window seat." } }, async ({ open, request }) => {
  const flight = await busyFlight(request);
  await test.step("Busy flight is seeded (idempotent)", async () => { await seedFlights([flight]); });
  await expect.poll(() => freeWindowSeats(request, flight.id), { timeout: (HOLD + 15) * 1000, message: "two window seats free" }).toHaveLength(2);
  const [first, last] = await freeWindowSeats(request, flight.id);
  const alice = await open("Alice", "left");
  const bob = await open("Bob", "right");
  await alice.shortHold(HOLD);
  await bob.shortHold(HOLD);

  await Promise.all([alice.selectFlight(flight), bob.selectFlight(flight)]);
  for (const t of [alice, bob]) await t.step(`Flight almost full: only ${first} and ${last} left by the window`, async () => {
    await expect(t.page.locator('button[title*="· Window · Available"]')).toHaveCount(2);
  });
  await Promise.all([alice.pickSeats([first]), bob.pickSeats([first])]);
  await Promise.all([alice.banner(`Both want ${first} and press Continue together`), bob.banner(`Both want ${first} and press Continue together`)]);
  await Promise.all([alice.continueButton().click(), bob.continueButton().click()]);

  const onReview = (t: Traveller) => t.reviewHeading().isVisible();
  await expect.poll(async () => Number(await onReview(alice)) + Number(await onReview(bob)), { timeout: 15_000 }).toBe(1);
  const [winner, loser] = (await onReview(alice)) ? [alice, bob] : [bob, alice];
  await winner.step(`Got ${first}`);
  await loser.step(`${first} just taken; grabs the last window seat, ${last}`, async () => {
    await expect(loser.page.getByText(/just taken|already taken/i).first()).toBeVisible();
    await expect(loser.seat(first)).toBeDisabled();
    await loser.seat(last).click();
  });
  await loser.holdAndContinue();
  await winner.step("No window seats left on the map", () => expect(winner.page.locator('button[title*="· Window · Available"]')).toHaveCount(0));
  expect((await orderState(request, winner.orderId!)).seats).toEqual([first]);
  expect((await orderState(request, loser.orderId!)).seats).toEqual([last]);
});
