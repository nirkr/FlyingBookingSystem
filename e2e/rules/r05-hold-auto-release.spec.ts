import { expect, freeSeats, orderState, randomFlight, test } from "./kit";

const HOLD = 20;

test(`E2E-04 · Hold expires (${HOLD} s): EXPIRED, and the seat frees on the other window`, async ({ open, request }) => {
  const flight = await randomFlight(request);
  const [seat] = await freeSeats(request, flight.id, 1);
  const alice = await open("Alice", "left");
  const bob = await open("Bob", "right");
  await alice.shortHold(HOLD);

  await Promise.all([alice.selectFlight(flight), bob.selectFlight(flight)]);
  await alice.pickSeats([seat]);
  await alice.holdAndContinue();
  await bob.step(`Sees ${seat} on hold, cannot pick it`, () => expect(bob.seat(seat)).toBeDisabled());

  await alice.step(`Waits out the ${HOLD} s hold`, () => expect(alice.outcome("expired")).toBeVisible({ timeout: (HOLD + 10) * 1000 }));
  await bob.step(`${seat} frees up live`, () => expect(bob.seat(seat)).toBeEnabled());
  expect((await orderState(request, alice.orderId!)).status).toBe("EXPIRED");
  await bob.pickSeats([seat]);
  await bob.holdAndContinue();
});
