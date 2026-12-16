import { expect, freeSeats, randomFlight, test, type Traveller } from "./kit";

test("E2E-02 · Seat race: two travellers click the same seat, one wins, the other sees it taken live", async ({ open, request }) => {
  const flight = await randomFlight(request);
  const [seat, fallback] = await freeSeats(request, flight.id, 2);
  const alice = await open("Alice", "left");
  const bob = await open("Bob", "right");

  await Promise.all([alice.selectFlight(flight), bob.selectFlight(flight)]);
  await Promise.all([alice.pickSeats([seat]), bob.pickSeats([seat])]);
  await Promise.all([alice.banner(`Both press Continue on ${seat} at the same instant`), bob.banner(`Both press Continue on ${seat} at the same instant`)]);
  await Promise.all([alice.continueButton().click(), bob.continueButton().click()]);

  const onReview = async (t: Traveller) => t.reviewHeading().isVisible();
  await expect.poll(async () => Number(await onReview(alice)) + Number(await onReview(bob)), { timeout: 15_000 }).toBe(1);
  const [winner, loser] = (await onReview(alice)) ? [alice, bob] : [bob, alice];
  await winner.step(`Won ${seat}: seat held, on Review`);
  await loser.step(`Lost ${seat}: sees it taken live`, async () => {
    await expect(loser.page.getByText(/just taken|already taken/i).first()).toBeVisible();
    await expect(loser.seat(seat)).toBeDisabled();
  });
  expect(await onReview(loser)).toBe(false);

  await loser.step(`Recovers with another seat, ${fallback}`, async () => {
    await loser.page.getByText(/just taken|already taken/i).first().click();
    await loser.seat(fallback).click();
  });
  await loser.holdAndContinue();
});
