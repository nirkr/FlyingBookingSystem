import { expect, freeSeats, orderState, randomFlight, seatStatus, test } from "./kit";

test("E2E-01 · Happy path: two seats, pay, CONFIRMED with a confirmation code", async ({ open, request }) => {
  const flight = await randomFlight(request);
  const seats = await freeSeats(request, flight.id, 2);
  const alice = await open("Alice");

  await alice.selectFlight(flight, 2);
  await alice.pickSeats(seats);
  await alice.holdAndContinue();
  await alice.step("Hold countdown starts near 15:00", async () => expect(await alice.holdSecondsLeft()).toBeGreaterThan(14 * 60));
  await alice.toPayment();
  await alice.pay("12345");
  await alice.step("Wait for the confirmation", () => expect(alice.outcome("booked")).toBeVisible({ timeout: 20_000 }));
  await alice.step("Confirmation code shown; seats BOOKED on the flight", async () => {
    const order = await orderState(request, alice.orderId!);
    expect(order.status).toBe("CONFIRMED");
    await expect(alice.page.getByText(order.confirmationCode!)).toBeVisible();
    for (const s of seats) expect(await seatStatus(request, flight.id, s)).toBe("BOOKED");
  });
});
