import { demo, expect, freeSeats, orderState, randomFlight, seatStatus, test } from "../tests/kit";
import { traceTexts } from "./api";

// 15 min in the spec; the API accepts holdSeconds (min 5), injected into the UI's POST /api/orders.
const HOLD = demo ? 10 : 6;

test(`R-05 · Seat hold auto-release (15 min → ${HOLD} s): EXPIRED, seat AVAILABLE, frees live on another window`, async ({ open, request }) => {
  const flight = await randomFlight(request);
  const [seat] = await freeSeats(request, flight.id, 1);
  const alice = await open("Alice", "left");
  const bob = await open("Bob", "right");
  await alice.shortHold(HOLD);

  await Promise.all([alice.selectFlight(flight), bob.selectFlight(flight)]);
  await alice.pickSeats([seat]);
  await alice.holdAndContinue();
  await alice.step("Open the admin trace panel", () => alice.showTrace());
  await alice.step(`Trace: hold timer set for ${HOLD}s`, () =>
    expect(alice.traceLines().filter({ hasText: `Hold timer set for ${HOLD}s` }).first()).toBeVisible());
  await bob.step(`Sees ${seat} on hold, cannot pick it`, () => expect(bob.seat(seat)).toBeDisabled());

  await alice.step(`Waits out the ${HOLD} s hold`, () => expect(alice.outcome("expired")).toBeVisible({ timeout: (HOLD + 10) * 1000 }));
  await alice.step("Trace: hold timer fired, seats released", async () => {
    await expect(alice.traceLines().filter({ hasText: "Hold timer fired" }).first()).toBeVisible();
    const trace = await traceTexts(request, alice.orderId!);
    expect(trace.some((t) => t.startsWith("FlightReleaseSeats succeeded"))).toBe(true);
  });
  await bob.step(`${seat} frees up live`, () => expect(bob.seat(seat)).toBeEnabled());
  expect((await orderState(request, alice.orderId!)).status).toBe("EXPIRED");
  expect(await seatStatus(request, flight.id, seat)).toBe("AVAILABLE");
  await bob.pickSeats([seat]);
  await bob.holdAndContinue();
});
