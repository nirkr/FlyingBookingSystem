import { expect, freeSeats, orderState, seatStatus, test } from "../kit";
import { seededFlight } from "./helpers";

test("J3 · Start over releases held seats at once", { annotation: { type: "checks", description: "Alice holds a seat, then chooses Start over. The order is CANCELLED and Bob, in another window, sees the seat free up immediately, with no 15-minute wait." } }, async ({ open, request }) => {
  const flight = await seededFlight(request);
  const [seat] = await freeSeats(request, flight.id, 1);
  const alice = await open("Alice", "left");
  const bob = await open("Bob", "right");

  await Promise.all([alice.selectFlight(flight), bob.selectFlight(flight)]);
  await alice.pickSeats([seat]);
  await alice.holdAndContinue();
  await bob.step(`Sees ${seat} on hold`, () => expect(bob.seat(seat)).toBeDisabled());

  await alice.step("Start over → second thoughts → Keep my seats", async () => {
    // The confirm needs the held seats from the order stream; the countdown shows they arrived.
    await expect(alice.page.getByRole("timer")).toBeVisible();
    await alice.page.getByRole("button", { name: /start over/i }).click();
    await alice.page.getByRole("button", { name: /keep my seats/i }).click();
    await expect(alice.reviewHeading()).toBeVisible();
    expect((await orderState(request, alice.orderId!)).status).toBe("SEATS_HELD");
  });
  await alice.step("Start over → Release and start over", async () => {
    const p = alice.page;
    await p.getByRole("button", { name: /start over/i }).click();
    await expect(p.getByRole("dialog")).toContainText(seat);
    await p.getByRole("button", { name: /release and start over/i }).click();
    await expect(p.getByRole("button", { name: /search flights/i })).toBeVisible();
  });
  await alice.step("Order CANCELLED, seat free immediately", async () => {
    await expect.poll(async () => (await orderState(request, alice.orderId!)).status, { timeout: 3000 }).toBe("CANCELLED");
    expect(await seatStatus(request, flight.id, seat)).toBe("AVAILABLE");
  });
  await bob.step(`${seat} frees up live, no 15-min wait`, () => expect(bob.seat(seat)).toBeEnabled({ timeout: 3000 }));
  await bob.pickSeats([seat]);
  await bob.holdAndContinue();
});
