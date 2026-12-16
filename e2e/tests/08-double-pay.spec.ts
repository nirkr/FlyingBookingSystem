import { expect, freeSeats, orderState, randomFlight, test } from "./kit";

test("E2E-08 · Double pay and refresh are safe: one charge, booking survives", async ({ open, request }) => {
  const flight = await randomFlight(request);
  const [seat] = await freeSeats(request, flight.id, 1);
  const alice = await open("Alice");
  const pays: number[] = [];
  alice.page.on("response", (r) => { if (r.url().endsWith("/pay")) pays.push(r.status()); });

  await alice.selectFlight(flight);
  await alice.pickSeats([seat]);
  await alice.holdAndContinue();
  await alice.toPayment();
  await alice.step("Double-click Pay", async () => {
    await alice.codeInput().fill("12345");
    await alice.payButton().dblclick();
  });
  await alice.step("A second Pay from another tab is rejected (409)", async () => {
    const res = await request.post(`/api/orders/${alice.orderId}/pay`, { data: { code: "12345" } });
    expect(res.status()).toBe(409);
  });
  await alice.step("Stepper is locked while paying; no way back to Seats", async () => {
    const back = alice.page.getByRole("button", { name: /seats$/i });
    if (await back.count()) await expect(back).toBeDisabled();
  });
  await expect(alice.outcome("booked")).toBeVisible({ timeout: 20_000 });
  expect(pays.filter((s) => s === 202)).toHaveLength(1);

  await alice.step("Refresh the page and reopen the flight", async () => {
    await alice.page.reload();
    await alice.selectFlight(flight);
  });
  await alice.step(`${seat} shows booked; order still CONFIRMED`, async () => {
    await expect(alice.seat(seat)).toBeDisabled();
    expect((await orderState(request, alice.orderId!)).status).toBe("CONFIRMED");
  });
});
