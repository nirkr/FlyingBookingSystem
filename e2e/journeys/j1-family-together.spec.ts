import { expect, orderState, seatStatus, test } from "../kit";
import { seatsTogether, seededFlight } from "./helpers";

test("J1 · Family of three books seats side by side and pays", async ({ open, request }) => {
  const flight = await seededFlight(request);
  const seats = await seatsTogether(request, flight.id, 3);
  const mom = await open("The Cohens");

  await mom.selectFlight(flight, 3);
  await mom.step("Busy seat map: some seats booked, some on hold", () => expect(mom.page.locator('button[title*="· Booked"]').first()).toBeVisible());
  await mom.pickSeats(seats);
  await mom.step(`Three seats in a row: ${seats.join(", ")}`, () => expect(mom.continueButton()).toHaveText(new RegExp(seats.join(", "))));
  await mom.holdAndContinue();
  await mom.step("Hold countdown starts near 15:00", async () => expect(await mom.holdSecondsLeft()).toBeGreaterThan(14 * 60));
  await mom.step("Review: 3 adults, total is 3 × fare", async () => {
    const order = await orderState(request, mom.orderId!);
    expect(order.seats.sort()).toEqual([...seats].sort());
    await expect(mom.page.getByText("3 adults")).toBeVisible();
    expect(order.total).toBe(order.fare * 3);
  });
  await mom.toPayment();
  await mom.pay("12345");
  await mom.step("Booked: confirmation code, all three seats BOOKED", async () => {
    await expect(mom.outcome("booked")).toBeVisible({ timeout: 20_000 });
    const order = await orderState(request, mom.orderId!);
    await expect(mom.page.getByText(order.confirmationCode!)).toBeVisible();
    for (const s of seats) expect(await seatStatus(request, flight.id, s)).toBe("BOOKED");
  });
});
