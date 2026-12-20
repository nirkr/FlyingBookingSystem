import type { Flight } from "./types";

// Test-only entry: e2e payment tests store a held order here to open on the payment step; users never set it.
export interface E2EResume {
  flight: Flight;
  orderId: string;
}

export function e2eResume(): E2EResume | null {
  const raw = sessionStorage.getItem("e2e-resume");
  return raw ? (JSON.parse(raw) as E2EResume) : null;
}
