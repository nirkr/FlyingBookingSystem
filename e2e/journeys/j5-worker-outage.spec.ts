import { execSync } from "node:child_process";
import { expect, freeSeats, randomFlight, test } from "../kit";

const compose = (cmd: string) => execSync(`docker compose ${cmd}`, { cwd: `${__dirname}/../..`, stdio: "ignore" });

test("J5 · Order survives a worker outage", { annotation: { type: "checks", description: "Stops the worker container, then Alice pays. The payment waits in Temporal; when the worker starts again the order completes as CONFIRMED. Nothing is lost." } }, async ({ open, request }) => {
  test.skip(!process.env.E2E_WORKER_OUTAGE, "opt-in: npm run outage (stops the shared worker)");
  const flight = await randomFlight(request);
  const [seat] = await freeSeats(request, flight.id, 1);
  const alice = await open("Alice");

  await alice.selectFlight(flight);
  await alice.pickSeats([seat]);
  await alice.holdAndContinue();
  await alice.toPayment();
  try {
    await alice.step("docker compose stop worker", async () => compose("stop worker"));
    await alice.pay("12345");
    await alice.step("Worker down: the request waits in Temporal", () => alice.page.waitForTimeout(5000));
    await alice.step("docker compose start worker", async () => compose("start worker"));
  } finally {
    compose("start worker");
  }
  await alice.step("Order resumes → CONFIRMED", () => expect(alice.outcome("booked")).toBeVisible({ timeout: 60_000 }));
});
