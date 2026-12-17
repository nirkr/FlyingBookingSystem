import { expect, freeSeats, orderState, seatStatus, test } from "../tests/kit";
import { seededFlight } from "./helpers";

const HOLD = 60;

test(`J2 · Traveller swaps seats on Review, the hold restarts, then pays (${HOLD} s hold)`, async ({ open, request }) => {
  const flight = await seededFlight(request);
  const [aisle, window] = await freeSeats(request, flight.id, 2);
  const dana = await open("Dana");
  await dana.shortHold(HOLD);

  await dana.selectFlight(flight);
  await dana.pickSeats([aisle]);
  await dana.holdAndContinue();
  await dana.step("Reads the review, timer ticking", () => expect.poll(() => dana.holdSecondsLeft(), { timeout: 30_000 }).toBeLessThanOrEqual(HOLD - 12));
  await dana.step(`Changes mind: back to Seats, ${aisle} → ${window}`, async () => {
    await dana.stepperSeats().click();
    await dana.seat(window).click();
  });
  await dana.holdAndContinue();
  await dana.step(`Hold restarted near ${HOLD} s; ${aisle} released`, async () => {
    await expect.poll(() => dana.holdSecondsLeft()).toBeGreaterThanOrEqual(HOLD - 4);
    expect((await orderState(request, dana.orderId!)).seats).toEqual([window]);
    expect(await seatStatus(request, flight.id, aisle)).toBe("AVAILABLE");
  });
  await dana.toPayment();
  await dana.pay("12345");
  await dana.step(`Booked ${window}`, async () => {
    await expect(dana.outcome("booked")).toBeVisible({ timeout: 20_000 });
    expect(await seatStatus(request, flight.id, window)).toBe("BOOKED");
  });
});
