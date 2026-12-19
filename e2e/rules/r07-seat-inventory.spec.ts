import { expect, freeSeats, randomFlight, test } from "../kit";
import { holdSeats, newOrder } from "./api";

const RACERS = 12;

test(`R-07 · No double booking: ${RACERS} orders race for one seat`, { annotation: { type: "checks", description: "API only, no browser. 12 orders try to hold the same seat at the same moment. Exactly one gets it; the other 11 get 409." } }, async ({ request }) => {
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
});
