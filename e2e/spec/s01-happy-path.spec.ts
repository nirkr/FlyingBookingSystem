import { expect, orderState, seatStatus, test } from "../kit";
import { pay } from "./api";
import { seatsTogether, seededFlight } from "./helpers";
import { seedFlights } from "../seed.mts";

// Also proves the real-time status rule: live countdown, PAYING, final status over SSE, no reload.
test("S-01 · Happy path: family of 3 books seats together, status updates live", { annotation: { type: "checks", description: "3 seats side by side, total 3 × fare\nCountdown ticks live\nPay → Processing payment\nBooked via live updates, no reload\nAlready paid: a second Pay or a cancel is refused (409)" } }, async ({ open, request }) => {
  const flight = await seededFlight(request);
  await test.step("Flight is partly booked by other travellers (seed, idempotent)", async () => { await seedFlights([flight]); });
  const seats = await seatsTogether(request, flight.id, 3);
  const mom = await open("The Cohens");
  const streams: string[] = [];
  mom.page.on("request", (r) => { if (r.url().includes("/events")) streams.push(r.url()); });

  await mom.selectFlight(flight, 3);
  await mom.step("Busy seat map: some seats booked, some on hold", () => expect(mom.page.locator('button[title*="· Booked"]').first()).toBeVisible());
  await mom.pickSeats(seats);
  await mom.step(`Three seats in a row: ${seats.join(", ")}`, () => expect(mom.continueButton()).toHaveText(new RegExp(seats.join(", "))));
  await mom.holdAndContinue();
  await mom.step("Hold countdown starts near 15:00 and ticks by itself", async () => {
    const start = await mom.holdSecondsLeft();
    expect(start).toBeGreaterThan(14 * 60);
    await expect.poll(() => mom.holdSecondsLeft(), { timeout: 5_000 }).toBeLessThan(start);
  });
  await mom.step("Review: 3 adults, total is 3 × fare", async () => {
    const order = await orderState(request, mom.orderId!);
    expect(order.seats.sort()).toEqual([...seats].sort());
    await expect(mom.page.getByText("3 adults")).toBeVisible();
    expect(order.total).toBe(order.fare * 3);
  });
  await mom.toPayment();
  // A reload would wipe this flag; it must still be there when the booking shows.
  await mom.page.evaluate(() => { (window as unknown as { noReload: boolean }).noReload = true; });
  await mom.pay("12345");
  await mom.step("Status PAYING: Processing payment, hold paused", async () => {
    await expect(mom.page.getByRole("heading", { name: /processing payment/i })).toBeVisible();
    await expect(mom.page.getByText(/hold paused while paying/i)).toBeVisible();
  });
  await mom.step("Booked: confirmation code, all three seats BOOKED", async () => {
    await expect(mom.outcome("booked")).toBeVisible({ timeout: 20_000 });
    const order = await orderState(request, mom.orderId!);
    await expect(mom.page.getByText(order.confirmationCode!)).toBeVisible();
    for (const s of seats) expect(await seatStatus(request, flight.id, s)).toBe("BOOKED");
  });
  await mom.step("Same page, no reload: the status came over the order's SSE stream", async () => {
    expect(await mom.page.evaluate(() => (window as unknown as { noReload?: boolean }).noReload)).toBe(true);
    expect(streams.some((u) => u.includes(`/api/orders/${mom.orderId}/events`))).toBe(true);
  });
  await mom.step("Already paid: a second Pay or a cancel is refused (409)", async () => {
    expect((await pay(request, mom.orderId!, "12345")).status()).toBe(409);
    expect((await request.post(`/api/orders/${mom.orderId}/cancel`)).status()).toBe(409);
    expect((await orderState(request, mom.orderId!)).status).toBe("CONFIRMED");
  });
});
