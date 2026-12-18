import { defineConfig } from "@playwright/test";

// DEMO=1: headed, slowed down, one test at a time, windows placed by the travellers fixture.
const demo = !!process.env.DEMO;

export default defineConfig({
  // rules: one spec rule each, R-01…R-08; journeys: traveller stories that cross rules, J1…J5.
  projects: [
    { name: "rules", testDir: "./rules" },
    { name: "journeys", testDir: "./journeys" },
  ],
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
    launchOptions: { slowMo: demo ? Number(process.env.SLOWMO ?? 400) : 0 },
    trace: "retain-on-failure",
    screenshot: "on",
  },
});
