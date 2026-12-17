import { expect, freeSeats, orderState, seatStatus, test } from "../tests/kit";
import { seededFlight } from "./helpers";

test("J4 · Card declined, traveller starts again and books the same seat", async ({ open, request }) => {
  const flight = await seededFlight(request);
  const [seat] = await freeSeats(request, flight.id, 1);
  const omer = await open("Omer");

  await omer.selectFlight(flight);
  await omer.pickSeats([seat]);
  await omer.holdAndContinue();
  await omer.toPayment();
  await omer.pay("00000");
  await omer.step("Declined after 3 attempts; seat released", async () => {
    await expect(omer.outcome("failed")).toBeVisible({ timeout: 20_000 });
    expect((await orderState(request, omer.orderId!)).status).toBe("PAYMENT_FAILED");
    expect(await seatStatus(request, flight.id, seat)).toBe("AVAILABLE");
  });
  const failed = omer.orderId;
  await omer.step("Search again", () => omer.page.getByRole("button", { name: /search again/i }).click());
  await omer.selectFlight(flight);
  await omer.pickSeats([seat]);
  await omer.holdAndContinue();
  await omer.toPayment();
  await omer.pay("12345");
  await omer.step(`Booked ${seat} on a new order`, async () => {
    await expect(omer.outcome("booked")).toBeVisible({ timeout: 20_000 });
    expect(omer.orderId).not.toBe(failed);
    expect(await seatStatus(request, flight.id, seat)).toBe("BOOKED");
  });
});
