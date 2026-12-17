import { expect, freeSeats, orderState, test } from "../tests/kit";
import { seededFlight } from "./helpers";

const HOLD = 20;

test(`J5 · Traveller walks away, the hold expires and the seat returns to the map (${HOLD} s hold)`, async ({ open, request }) => {
  const flight = await seededFlight(request);
  const [seat] = await freeSeats(request, flight.id, 1);
  const noa = await open("Noa");
  await noa.shortHold(HOLD);

  await noa.selectFlight(flight);
  await noa.pickSeats([seat]);
  await noa.holdAndContinue();
  await noa.step(`Walks away for coffee; ${HOLD} s hold runs out`, () => expect(noa.outcome("expired")).toBeVisible({ timeout: (HOLD + 15) * 1000 }));
  expect((await orderState(request, noa.orderId!)).status).toBe("EXPIRED");
  await noa.step("Comes back, searches again", () => noa.page.getByRole("button", { name: /search again/i }).click());
  await noa.selectFlight(flight);
  await noa.step(`${seat} is available again`, async () => {
    await expect(noa.seat(seat)).toBeEnabled();
    await expect(noa.seat(seat)).toHaveAttribute("title", /Available/);
  });
});
