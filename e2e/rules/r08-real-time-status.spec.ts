import { expect, freeSeats, randomFlight, test } from "../tests/kit";

test("R-08 · Real-time status: live countdown, PAYING, then the final status pushed over SSE without a reload", async ({ open, request }) => {
  const flight = await randomFlight(request);
  const [seat] = await freeSeats(request, flight.id, 1);
  const alice = await open("Alice");
  const streams: string[] = [];
  alice.page.on("request", (r) => { if (r.url().includes("/events")) streams.push(r.url()); });

  await alice.selectFlight(flight);
  await alice.pickSeats([seat]);
  await alice.holdAndContinue();
  await alice.step("Seat timer counts down on its own", async () => {
    const before = await alice.holdSecondsLeft();
    await expect.poll(() => alice.holdSecondsLeft(), { timeout: 5_000 }).toBeLessThan(before);
  });
  await alice.toPayment();
  await alice.page.evaluate(() => { (window as unknown as { noReload: boolean }).noReload = true; });
  await alice.pay("12345");
  await alice.step("Status PAYING: Processing payment, hold paused", async () => {
    await expect(alice.page.getByRole("heading", { name: /processing payment/i })).toBeVisible();
    await expect(alice.page.getByText(/hold paused while paying/i)).toBeVisible();
  });
  await alice.step("Final status arrives by itself (CONFIRMED; PAYMENT_FAILED at 0.3% odds)", () =>
    expect(alice.outcome("booked").or(alice.outcome("failed"))).toBeVisible({ timeout: 15_000 }));
  await alice.step("Same page, no reload; the order came over its SSE stream", async () => {
    expect(await alice.page.evaluate(() => (window as unknown as { noReload?: boolean }).noReload)).toBe(true);
    expect(streams.some((u) => u.includes(`/api/orders/${alice.orderId}/events`))).toBe(true);
  });
});
