import { expect, freeSeats, orderState, randomFlight, seatStatus, test } from "../kit";
import { holdSeats, newOrder } from "./api";

const RACERS = 50;

test(`S-08 · Seat inventory under contention: ${RACERS} parallel holds, one owner per seat (API)`, { annotation: { type: "checks", description: `${RACERS} orders grab one seat at once → 1 wins, ${RACERS - 1} get 409\n9 orders race overlapping seat pairs → all or nothing` } }, async ({ request }) => {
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
    // Only the winner holds a seat; the losers hold nothing and expire on their own.
    await request.post(`/api/orders/${winner}/cancel`);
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
    await request.post(`/api/orders/${racers[res.indexOf(200)]}/cancel`);
  });
});
