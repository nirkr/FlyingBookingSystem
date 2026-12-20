import { defineConfig } from "@playwright/test";

// DEMO=1: headed, slowed down, one test at a time, windows placed by the travellers fixture.
const demo = !!process.env.DEMO;

export default defineConfig({
  // One test per spec requirement, S-01…S-08, in spec order.
  testDir: "./spec",
  timeout: 150_000,
  expect: { timeout: 10_000 },
  fullyParallel: !demo,
  workers: demo ? 1 : 4,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: process.env.BASE_URL ?? "http://localhost:8080",
    channel: process.env.PW_CHANNEL || "chrome",
    headless: !demo,
    viewport: demo ? null : { width: 1280, height: 900 },
    // No slowMo by default: it delays every protocol call, so each click lagged ~2 s. Pacing comes from the cursor glide and step pauses.
    launchOptions: { slowMo: demo ? Number(process.env.SLOWMO ?? 0) : 0 },
    trace: "retain-on-failure",
    screenshot: "on",
  },
});
