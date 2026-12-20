import { expect, freeSeats, orderState, randomFlight, test } from "../kit";

test("S-05 · Seat inventory: Alice holds the seat Bob was about to take", { annotation: { type: "checks", description: "Bob picks a seat; Alice holds it first\nBob is told live it was just taken; he can't hold it\nAlice starts over → the seat frees live\nBob's pick comes back; he holds it" } }, async ({ open, request }) => {
  const flight = await randomFlight(request);
  const [seat] = await freeSeats(request, flight.id, 1);
  const alice = await open("Alice", "left");
  const bob = await open("Bob", "right");
  await Promise.all([alice.selectFlight(flight), bob.selectFlight(flight)]);

  await bob.step(`Picks ${seat}, hasn't pressed Continue yet`, async () => {
    await bob.seat(seat).click();
    await expect(bob.continueButton()).toHaveText(new RegExp(seat));
  });
  await alice.pickSeats([seat]);
  await alice.holdAndContinue();
  await alice.step(`${seat} is held for Alice; on to review`, () => expect(alice.reviewHeading()).toBeVisible());

  await bob.step(`Told live: ${seat} was just taken; it shows as held; the button asks for another seat`, async () => {
    await expect(bob.page.getByText(`${seat} was just taken`)).toBeVisible();
    await expect(bob.seat(seat)).toBeDisabled();
    await expect(bob.page.getByRole("button", { name: "Pick 1 more seat" })).toBeDisabled();
  });

  await alice.step(`Changes her mind: Start over → release ${seat}`, async () => {
    const p = alice.page;
    await p.getByRole("button", { name: /start over/i }).click();
    await expect(p.getByRole("dialog")).toContainText(seat);
    await p.getByRole("button", { name: /release and start over/i }).click();
    await expect.poll(async () => (await orderState(request, alice.orderId!)).status, { timeout: 3000 }).toBe("CANCELLED");
  });
  await bob.step(`${seat} frees up live; his pick comes back, no reload`, async () => {
    await expect(bob.seat(seat)).toBeEnabled({ timeout: 3000 });
    await expect(bob.page.getByText(/was just taken/)).toHaveCount(0);
    await expect(bob.continueButton()).toHaveText(new RegExp(seat));
  });
  await bob.holdAndContinue();
  await bob.step(`${seat} is held for Bob`, async () => {
    await expect(bob.reviewHeading()).toBeVisible();
    expect((await orderState(request, bob.orderId!)).seats).toEqual([seat]);
  });
});
