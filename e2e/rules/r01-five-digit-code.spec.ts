import { expect, freeSeats, orderState, randomFlight, test } from "../kit";
import { holdSeats, newOrder, pay, traceTexts } from "./api";

// Each is rejected before the gateway: 400, no payment attempt.
const BAD_CODES: [string, unknown][] = [
  ["4 digits", "1234"],
  ["6 digits", "123456"],
  ["a letter", "12a45"],
  ["empty", ""],
  ["leading space", " 12345"],
  ["trailing newline", "12345\n"],
  ["sign", "-1234"],
  ["full-width digits", "１２３４５"],
  ["a number, not a string", 12345],
];

test("R-01 · Payment code must be exactly 5 digits", { annotation: { type: "checks", description: "API only, no browser. Sends 9 bad codes (4 or 6 digits, a letter, spaces, a sign, full-width digits, a number): each gets 400 and never reaches the payment gateway. Then 12345 goes through." } }, async ({ request }) => {
  const flight = await randomFlight(request);
  const [seat] = await freeSeats(request, flight.id, 1);
  const order = await newOrder(request, flight.id);
  expect((await holdSeats(request, order, [seat])).status()).toBe(200);

  for (const [why, code] of BAD_CODES) {
    await test.step(`${why}: ${JSON.stringify(code)} → 400`, async () => {
      const res = await pay(request, order, code);
      expect(res.status()).toBe(400);
      expect((await res.json()).type).toMatch(/InvalidCode|InvalidRequest/);
    });
  }
  expect((await orderState(request, order)).status).toBe("SEATS_HELD");

  await test.step("Valid 12345 is the only code that reaches the gateway", async () => {
    expect((await pay(request, order, "12345")).status()).toBe(202);
    const trace = await traceTexts(request, order);
    expect(trace.filter((t) => t === "Update Pay accepted")).toHaveLength(1);
    const payAt = trace.indexOf("Update Pay accepted");
    expect(trace.findIndex((t) => t.startsWith("ValidatePaymentCode"))).toBeGreaterThan(payAt);
  });
});
