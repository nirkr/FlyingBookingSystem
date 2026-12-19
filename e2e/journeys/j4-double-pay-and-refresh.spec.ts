import { expect, freeSeats, orderState, randomFlight, test } from "../kit";

test("J4 · Double Pay and page refresh are safe", { annotation: { type: "checks", description: "Alice double-clicks Pay and a second tab pays too: only one payment is accepted, so one charge. After a page refresh the seat is still booked." } }, async ({ open, request }) => {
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
    // Wait for the browser's Pay to land first; under load the API call could otherwise overtake it.
    await expect.poll(() => pays.includes(202), { timeout: 10_000 }).toBe(true);
    const res = await request.post(`/api/orders/${alice.orderId}/pay`, { data: { code: "12345" } });
    expect(res.status()).toBe(409);
  });
  await alice.step("Stepper is locked while paying; no way back to Seats", async () => {
    const back = alice.stepperSeats();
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
