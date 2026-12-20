import { expect, freeSeats, randomFlight, seatStatus, test } from "../kit";
import { holdSeats, newOrder } from "./api";

const RACERS = 12;

test(`R-07 · Seat inventory: ${RACERS} parallel orders, never a double booking`, { annotation: { type: "checks", description: "API only, no browser\n12 orders grab one seat at once\nOne wins, 11 get 409\nOverlapping seat pairs: all or nothing" } }, async ({ request }) => {
  const flight = await randomFlight(request);
  const [seat] = await freeSeats(request, flight.id, 1);
  const orders = await Promise.all(Array.from({ length: RACERS }, () => newOrder(request, flight.id)));

  const codes = await Promise.all(orders.map(async (o) => (await holdSeats(request, o, [seat])).status()));
  expect(codes.filter((c) => c === 200), `codes: ${codes.join(",")}`).toHaveLength(1);
  expect(codes.filter((c) => c === 409)).toHaveLength(RACERS - 1);

  const winner = orders[codes.indexOf(200)];
  const { seats } = await (await request.get(`/api/flights/${flight.id}/seats`)).json();
  expect(seats[seat]).toMatchObject({ status: "HELD", orderId: winner });
  for (const o of orders) {
    const { status, seats: held } = await (await request.get(`/api/orders/${o}`)).json();
    expect([status, held]).toEqual(o === winner ? ["SEATS_HELD", [seat]] : ["CREATED", []]);
  }
  await Promise.all(orders.map((o) => request.post(`/api/orders/${o}/cancel`)));

  await test.step("Overlapping pairs race: one order gets both seats, no one gets half", async () => {
    const [a, b, c] = await freeSeats(request, flight.id, 3);
    const pairs = [[a, b], [b, c], [a, c]];
    const racers = await Promise.all(Array.from({ length: 9 }, () => newOrder(request, flight.id)));
    const res = await Promise.all(racers.map(async (o, i) => (await holdSeats(request, o, pairs[i % 3])).status()));
    expect(res.filter((c) => c === 200), `codes: ${res.join(",")}`).toHaveLength(1);
    expect(res.filter((c) => c === 409)).toHaveLength(8);
    const won = pairs[res.indexOf(200) % 3];
    for (const o of racers) {
      const { seats: held } = await (await request.get(`/api/orders/${o}`)).json();
      expect(held).toEqual(o === racers[res.indexOf(200)] ? won : []);
    }
    const spare = [a, b, c].find((s) => !won.includes(s))!;
    expect(await seatStatus(request, flight.id, spare)).toBe("AVAILABLE");
    await Promise.all(racers.map((o) => request.post(`/api/orders/${o}/cancel`)));
  });
});
