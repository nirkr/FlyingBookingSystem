import type { Flight } from "./types";

// Test-only entry: the Playwright kit stores a held order here so a payment test can open on the payment step.
// Users never set it; for them a refresh still starts at search (docs/DECISIONS.md #20).
export interface E2EResume {
  flight: Flight;
  orderId: string;
}

export function e2eResume(): E2EResume | null {
  const raw = sessionStorage.getItem("e2e-resume");
  return raw ? (JSON.parse(raw) as E2EResume) : null;
}
