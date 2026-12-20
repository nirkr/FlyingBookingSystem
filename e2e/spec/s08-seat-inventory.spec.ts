import { expect, freeSeats, orderState, randomFlight, seatStatus, test, type Traveller } from "../kit";
import { holdSeats, newOrder } from "./api";

const RACERS = 12;

test("S-08 · Seat inventory: a seat has one owner at a time", { annotation: { type: "checks", description: `API: ${RACERS} orders grab one seat → 1 wins, ${RACERS - 1} get 409\nAPI: overlapping seat pairs → all or nothing\nUI: Alice and Bob click the same seat → one gets it, the other sees it taken\nThe winner starts over → the seat frees live for the other` } }, async ({ open, request }) => {
  const flight = await randomFlight(request);

  await test.step(`API: ${RACERS} orders grab one seat at once → exactly one wins`, async () => {
    const [seat] = await freeSeats(request, flight.id, 1);
    const orders = await Promise.all(Array.from({ length: RACERS }, () => newOrder(request, flight.id)));
    const codes = await Promise.all(orders.map(async (o) => (await holdSeats(request, o, [seat])).status()));
    expect(codes.filter((c) => c === 200), `codes: ${codes.join(",")}`).toHaveLength(1);
    expect(codes.filter((c) => c === 409)).toHaveLength(RACERS - 1);
    const winner = orders[codes.indexOf(200)];
    const { seats } = await (await request.get(`/api/flights/${flight.id}/seats`)).json();
    expect(seats[seat]).toMatchObject({ status: "HELD", orderId: winner });
    for (const o of orders) {
      const { status, seats: held } = await orderState(request, o);
      expect([status, held]).toEqual(o === winner ? ["SEATS_HELD", [seat]] : ["CREATED", []]);
    }
    await Promise.all(orders.map((o) => request.post(`/api/orders/${o}/cancel`)));
  });

  await test.step("API: overlapping seat pairs race → one order gets both seats, no one gets half", async () => {
    const [a, b, c] = await freeSeats(request, flight.id, 3);
    const pairs = [[a, b], [b, c], [a, c]];
    const racers = await Promise.all(Array.from({ length: 9 }, () => newOrder(request, flight.id)));
    const res = await Promise.all(racers.map(async (o, i) => (await holdSeats(request, o, pairs[i % 3])).status()));
    expect(res.filter((c) => c === 200), `codes: ${res.join(",")}`).toHaveLength(1);
    expect(res.filter((c) => c === 409)).toHaveLength(8);
    const won = pairs[res.indexOf(200) % 3];
    for (const o of racers) expect((await orderState(request, o)).seats).toEqual(o === racers[res.indexOf(200)] ? won : []);
    expect(await seatStatus(request, flight.id, [a, b, c].find((s) => !won.includes(s))!)).toBe("AVAILABLE");
    await Promise.all(racers.map((o) => request.post(`/api/orders/${o}/cancel`)));
  });

  const [seat] = await freeSeats(request, flight.id, 1);
  const alice = await open("Alice", "left");
  const bob = await open("Bob", "right");
  await Promise.all([alice.selectFlight(flight), bob.selectFlight(flight)]);
  await Promise.all([alice.pickSeats([seat]), bob.pickSeats([seat])]);
  await Promise.all([alice.banner(`Both want ${seat} and press Continue at the same moment`), bob.banner(`Both want ${seat} and press Continue at the same moment`)]);
  await Promise.all([alice.continueButton().click(), bob.continueButton().click()]);

  const onReview = (t: Traveller) => t.reviewHeading().isVisible();
  await expect.poll(async () => Number(await onReview(alice)) + Number(await onReview(bob)), { timeout: 15_000 }).toBe(1);
  const [winner, loser] = (await onReview(alice)) ? [alice, bob] : [bob, alice];
  await winner.step(`First: ${seat} is held for ${winner.name}; on to review`);
  await loser.step(`Second: told ${seat} was just taken; it shows as held on the map and can't be picked`, async () => {
    await expect(loser.page.getByText(/just taken|already taken/i).first()).toBeVisible();
    await expect(loser.seat(seat)).toBeDisabled();
  });
  expect((await orderState(request, winner.orderId!)).seats).toEqual([seat]);

  await winner.step(`Changes mind: Start over → release ${seat}`, async () => {
    const p = winner.page;
    await expect(p.getByRole("timer")).toBeVisible();
    await p.getByRole("button", { name: /start over/i }).click();
    await expect(p.getByRole("dialog")).toContainText(seat);
    await p.getByRole("button", { name: /release and start over/i }).click();
    await expect.poll(async () => (await orderState(request, winner.orderId!)).status, { timeout: 3000 }).toBe("CANCELLED");
  });
  await loser.step(`${seat} frees up live on ${loser.name}'s map, no reload, no 15-min wait`, () => expect(loser.seat(seat)).toBeEnabled({ timeout: 3000 }));
  await loser.step(`${seat} is back in ${loser.name}'s pick; continues with it`, async () => {
    // The pick keeps a seat that was taken and restores it once the seat is free again.
    if (!new RegExp(seat).test(await loser.continueButton().innerText())) await loser.seat(seat).click();
    await expect(loser.continueButton()).toHaveText(new RegExp(seat));
  });
  await loser.holdAndContinue();
  expect((await orderState(request, loser.orderId!)).seats).toEqual([seat]);
});
