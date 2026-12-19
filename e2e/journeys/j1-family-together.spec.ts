import { expect, orderState, seatStatus, test } from "../kit";
import { seatsTogether, seededFlight } from "./helpers";

// Also proves spec rule "real-time status" (was R-08): live countdown, PAYING, final status over SSE, no reload.
test("J1 · Family of three books seats together and pays", { annotation: { type: "checks", description: "Happy path end to end on a partly booked flight: 3 passengers pick seats side by side, the total is 3 × fare and payment succeeds. Along the way the countdown ticks by itself, Pay shows Processing payment, and the booking arrives over SSE with no page reload." } }, async ({ open, request }) => {
  const flight = await seededFlight(request);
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
});
