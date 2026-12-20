import { expect, freeSeats, orderState, randomFlight, test } from "../kit";
import { pay, traceTexts } from "./api";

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

test("S-02 · Payment code: only exactly 5 digits are accepted", { annotation: { type: "checks", description: "Pay form: letters dropped, max 5 digits, Pay off until 5\nServer: 9 bad codes → each 400, none reach the gateway\n12345 goes through" } }, async ({ open, request }) => {
  const flight = await randomFlight(request);
  const [seat] = await freeSeats(request, flight.id, 1);
  const alice = await open("Alice");
  await alice.openAtPayment(request, flight, seat);
  const order = alice.orderId!;

  await alice.step("Pay form: typing 12a4 keeps only digits; Pay stays off under 5 digits", async () => {
    await alice.codeInput().pressSequentially("12a4");
    await expect(alice.codeInput()).toHaveValue("124");
    await expect(alice.payButton()).toBeDisabled();
  });
  await alice.step("Pay form: 1234567 stops at 5 digits", async () => {
    await alice.codeInput().fill("");
    await alice.codeInput().pressSequentially("1234567");
    await expect(alice.codeInput()).toHaveValue("12345");
  });
  for (const [why, code] of BAD_CODES) {
    await alice.step(`Server, bypassing the form: ${why} ${JSON.stringify(code)} → 400`, async () => {
      const res = await pay(request, order, code);
      expect(res.status()).toBe(400);
      expect((await res.json()).type).toMatch(/InvalidCode|InvalidRequest/);
    });
  }
  await alice.step("Order still SEATS_HELD; the trace shows no Pay accepted", async () => {
    expect((await orderState(request, order)).status).toBe("SEATS_HELD");
    await expect(alice.traceLines().filter({ hasText: "Update Pay accepted" })).toHaveCount(0);
  });
  await alice.step("Pay with 12345 in the form → the only code that reaches the gateway", async () => {
    await alice.payButton().click();
    await expect(alice.traceLines().filter({ hasText: "ValidatePaymentCode attempt 1 running" })).toHaveCount(1);
    const trace = await traceTexts(request, order);
    expect(trace.filter((t) => t === "Update Pay accepted")).toHaveLength(1);
    expect(trace.findIndex((t) => t.startsWith("ValidatePaymentCode"))).toBeGreaterThan(trace.indexOf("Update Pay accepted"));
  });
});
