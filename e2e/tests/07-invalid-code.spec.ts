import { expect, freeSeats, orderState, randomFlight, test } from "./kit";

test("E2E-07 · Invalid code is rejected without using a payment attempt", async ({ open, request }) => {
  const flight = await randomFlight(request);
  const [seat] = await freeSeats(request, flight.id, 1);
  const alice = await open("Alice");

  await alice.selectFlight(flight);
  await alice.pickSeats([seat]);
  await alice.holdAndContinue();
  await alice.toPayment();
  await alice.step("4 digits: Pay stays disabled", async () => {
    await alice.codeInput().fill("1234");
    await expect(alice.payButton()).toBeDisabled();
  });
  await alice.step("Letters are stripped: 12a45 → 1245", async () => {
    await alice.codeInput().fill("");
    await alice.codeInput().pressSequentially("12a45");
    await expect(alice.codeInput()).toHaveValue("1245");
    await expect(alice.payButton()).toBeDisabled();
  });
  await alice.step("Server also rejects 12a45 with 400; order still SEATS_HELD", async () => {
    const res = await request.post(`/api/orders/${alice.orderId}/pay`, { data: { code: "12a45" } });
    expect(res.status()).toBe(400);
    expect((await orderState(request, alice.orderId!)).status).toBe("SEATS_HELD");
  });
  await alice.pay("12345");
  await alice.step("Valid code still gets all its attempts → CONFIRMED", () => expect(alice.outcome("booked")).toBeVisible({ timeout: 20_000 }));
});
