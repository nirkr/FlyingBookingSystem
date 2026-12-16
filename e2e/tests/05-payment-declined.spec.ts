import { expect, freeSeats, orderState, randomFlight, seatStatus, test } from "./kit";

test("E2E-05 · Declined payment (00000): PAYMENT_FAILED after 3 attempts, seat freed", async ({ open, request }) => {
  const flight = await randomFlight(request);
  const [seat] = await freeSeats(request, flight.id, 1);
  const alice = await open("Alice");

  await alice.selectFlight(flight);
  await alice.pickSeats([seat]);
  await alice.holdAndContinue();
  await alice.toPayment();
  await alice.pay("00000");
  await alice.step("Gateway declines 3 times", () => expect(alice.outcome("failed")).toBeVisible({ timeout: 20_000 }));
  await alice.step(`Reason mentions 3 attempts; ${seat} AVAILABLE again`, async () => {
    await expect(alice.page.getByText(/3 attempts/i)).toBeVisible();
    expect((await orderState(request, alice.orderId!)).status).toBe("PAYMENT_FAILED");
    expect(await seatStatus(request, flight.id, seat)).toBe("AVAILABLE");
  });
});
