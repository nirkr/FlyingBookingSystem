import { test as base, expect, type APIRequestContext, type Browser, type Page } from "@playwright/test";

export { expect };

export const demo = !!process.env.DEMO;
const [screenW, screenH] = (process.env.DEMO_SCREEN ?? "1512x982").split("x").map(Number);
const TEMPORAL_UI = process.env.TEMPORAL_UI ?? "http://localhost:8233";
// Pause after each banner in demo mode so the audience can read it.
const DEMO_PAUSE_MS = Number(process.env.DEMO_PAUSE_MS ?? 800);
const DESTINATIONS = ["LHR", "CDG", "ATH", "JFK", "BKK"];

export interface Flight {
  id: string;
  number: string;
  origin: string;
  destination: string;
  departsAt: string;
}

type Slot = "full" | "left" | "right";

const isoDate = (d: Date) => d.toISOString().slice(0, 10);
const pick = <T>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];

// randomFlight picks a random future flight so reruns don't meet persisted seat state.
export async function randomFlight(request: APIRequestContext): Promise<Flight> {
  const day = isoDate(new Date(Date.now() + (2 + Math.floor(Math.random() * 55)) * 86_400_000));
  const res = await request.get(`/api/flights?from=TLV&to=${pick(DESTINATIONS)}&dateFrom=${day}&dateTo=${day}`);
  expect(res.ok()).toBeTruthy();
  return pick((await res.json()) as Flight[]);
}

// freeSeats returns n random AVAILABLE seats on the flight.
export async function freeSeats(request: APIRequestContext, flightId: string, n: number): Promise<string[]> {
  const { seats } = (await (await request.get(`/api/flights/${flightId}/seats`)).json()) as { seats: Record<string, { status: string }> };
  return Object.keys(seats).filter((id) => seats[id].status === "AVAILABLE").sort(() => Math.random() - 0.5).slice(0, n);
}

export async function seatStatus(request: APIRequestContext, flightId: string, seat: string) {
  const { seats } = await (await request.get(`/api/flights/${flightId}/seats`)).json();
  return seats[seat]?.status as string;
}

export async function orderState(request: APIRequestContext, orderId: string) {
  return (await (await request.get(`/api/orders/${orderId}`)).json()) as { status: string; fare: number; total: number; seats: string[]; failureReason?: string; confirmationCode?: string };
}

// Traveller drives one browser window through the booking UI, by role, visible text and seat titles.
export class Traveller {
  orderId: string | null = null;
  private steps = 0;

  // title is the full test title, e.g. "R-06 · Timer refresh on seat change (15 min → 8 s): changing seats restarts the hold".
  constructor(readonly page: Page, readonly name: string, private readonly title: string) {
    page.on("response", async (res) => {
      if (res.request().method() === "POST" && res.url().endsWith("/api/orders") && res.ok()) {
        this.orderId = (await res.json()).orderId;
        base.info().annotations.push({ type: `${name}'s order (Temporal)`, description: `${TEMPORAL_UI}/namespaces/default/workflows/order-${this.orderId}` });
      }
    });
  }

  // step shows the action in the on-page banner and as a step in the HTML report.
  async step<T>(text: string, fn: () => Promise<T> = async () => undefined as T): Promise<T> {
    return base.step(`${this.name}: ${text}`, async () => {
      await this.banner(text);
      if (demo) await this.page.waitForTimeout(DEMO_PAUSE_MS);
      return fn();
    });
  }

  // banner: a small card at the bottom left with the test, what it checks, and the action now running.
  async banner(text: string) {
    const [, head = this.title, goal = ""] = this.title.match(/^(.+?)(?::\s+(.*))?$/) ?? [];
    const who = `${this.name} · step ${++this.steps}`;
    await this.page.evaluate(([head, goal, who, text]) => {
      // A closed shadow root keeps the banner out of Playwright's text and role queries.
      const w = window as unknown as { __e2eBanner?: ShadowRoot };
      if (!w.__e2eBanner) {
        const host = document.createElement("div");
        host.style.cssText = "position:fixed;left:12px;bottom:12px;z-index:2147483647;pointer-events:none;max-width:calc(100vw - 24px)";
        document.body.appendChild(host);
        w.__e2eBanner = host.attachShadow({ mode: "closed" });
      }
      w.__e2eBanner.innerHTML = `<div style="width:min(420px,calc(100vw - 24px));background:rgba(15,23,42,.92);color:#fff;font:13px/1.35 system-ui,sans-serif;padding:9px 12px;border-radius:8px;box-shadow:0 4px 16px rgba(0,0,0,.3);border-left:4px solid #f59e0b">`
        + `<div class="h" style="font-weight:700"></div><div class="g" style="opacity:.7;margin-top:1px"></div>`
        + `<div style="margin-top:6px;padding-top:6px;border-top:1px solid rgba(255,255,255,.15)"><span class="w" style="color:#fbbf24;font-size:12px;font-weight:600"></span><div class="a" style="font-weight:600;font-size:14px"></div></div></div>`;
      const set = (c: string, t: string) => { const el = w.__e2eBanner!.querySelector(`.${c}`) as HTMLElement; el.textContent = t; el.style.display = t ? "" : "none"; };
      set("h", head); set("g", goal ? `Checks: ${goal}` : ""); set("w", who); set("a", text);
    }, [head, goal, who, text] as const);
  }

  // shortHold rewrites the UI's POST /api/orders to ask for a short hold (API minimum is 5 s).
  async shortHold(seconds: number) {
    await this.page.route("**/api/orders", async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      await route.continue({ postData: JSON.stringify({ ...route.request().postDataJSON(), holdSeconds: seconds }) });
    });
  }

  async selectFlight(flight: Flight, passengers = 1) {
    const day = flight.departsAt.slice(0, 10);
    await this.step(`Search ${flight.origin} → ${flight.destination} on ${day}`, async () => {
      const p = this.page;
      await p.getByRole("combobox", { name: "From", exact: true }).selectOption(flight.origin);
      await p.getByRole("combobox", { name: "To", exact: true }).selectOption(flight.destination);
      await p.getByLabel("Departure from").fill(day);
      await p.getByLabel("Departure until").fill(day);
      await p.getByRole("combobox", { name: "Passengers" }).selectOption(String(passengers));
      // A changed query refetches: wait for it so a stale list (same number, other days) can't be clicked.
      const search = p.getByRole("button", { name: /search flights/i });
      if (!(await p.getByText(/search to update the flights/i).isVisible())) return search.click();
      await Promise.all([p.waitForResponse((r) => r.url().includes("/api/flights?") && r.url().includes(`dateTo=${day}`)), search.click()]);
    });
    await this.step(`Select flight ${flight.number}`, async () => {
      const select = this.page.getByRole("listitem").filter({ hasText: flight.number }).getByRole("button", { name: "Select" });
      await expect(select).toHaveCount(1);
      await select.click();
    });
    await expect(this.seat("1A")).toBeVisible();
  }

  seat(id: string) {
    return this.page.locator(`button[title^="${id} · "]`);
  }

  async pickSeats(ids: string[]) {
    await this.step(`Pick seat${ids.length > 1 ? "s" : ""} ${ids.join(", ")}`, async () => {
      for (const id of ids) await this.seat(id).click();
    });
  }

  continueButton() {
    return this.page.getByRole("button", { name: /continue/i }).and(this.page.locator(":not([title])"));
  }

  reviewHeading() {
    return this.page.getByRole("heading", { name: /review/i });
  }

  async holdAndContinue() {
    await this.step("Hold seats & continue", () => this.continueButton().click());
    await expect(this.reviewHeading()).toBeVisible();
  }

  // stepperSeats is the stepper's "Seats" step ("✓Seats"), not the dialog's "Keep my seats".
  stepperSeats() {
    return this.page.getByRole("button", { name: /^(✓|\d)\s*seats$/i });
  }

  // holdSecondsLeft reads the top-bar countdown ("Seats held for 0:18").
  async holdSecondsLeft(): Promise<number> {
    const text = await this.page.getByRole("timer").innerText();
    const m = text.match(/(\d+):(\d{2})/);
    if (!m) throw new Error(`no countdown in "${text}"`);
    return Number(m[1]) * 60 + Number(m[2]);
  }

  async toPayment() {
    await this.step("Review → continue to payment", () => this.page.getByRole("button", { name: /continue to payment/i }).click());
    await expect(this.codeInput()).toBeVisible();
  }

  codeInput() {
    return this.page.getByLabel(/payment code/i);
  }

  payButton() {
    return this.page.getByRole("button", { name: /^pay\b/i });
  }

  async pay(code: string) {
    await this.step(`Pay with code ${code}`, async () => {
      await this.codeInput().fill(code);
      await this.payButton().click();
    });
  }

  // showTrace turns on the admin trace panel (Lab's "trace" flag) and expands it; needs an order.
  async showTrace() {
    await this.page.evaluate(() => {
      localStorage.setItem("trace", "on");
      window.dispatchEvent(new Event("local-flag"));
    });
    await this.page.getByRole("button", { name: /^Trace · \d+/ }).click();
    await expect(this.traceLines().first()).toBeVisible();
  }

  traceLines() {
    return this.page.getByRole("region", { name: "Workflow trace" }).locator("li");
  }

  // traceEntries reads the panel as {ms since midnight UTC, text}; each line starts with "HH:MM:SS.mmm".
  async traceEntries(): Promise<{ ms: number; text: string }[]> {
    return (await this.traceLines().allInnerTexts()).map((line) => {
      const m = line.match(/^(\d\d):(\d\d):(\d\d\.\d{3})\s*(.*)$/s);
      if (!m) throw new Error(`no time in trace line "${line}"`);
      return { ms: ((Number(m[1]) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000, text: m[4] };
    });
  }

  outcome(kind: "booked" | "failed" | "expired") {
    const name = { booked: /booked/i, failed: /payment failed/i, expired: /expired/i }[kind];
    return this.page.getByRole("heading", { name });
  }
}

type Open = (name: string, slot?: Slot) => Promise<Traveller>;

// placeWindow puts a headed window on the left/right half (or full width) of the screen.
async function placeWindow(page: Page, slot: Slot) {
  const half = Math.floor(screenW / 2);
  const left = slot === "right" ? half : 0;
  const width = slot === "full" ? screenW : half;
  const cdp = await page.context().newCDPSession(page);
  const { windowId } = await cdp.send("Browser.getWindowForTarget");
  await cdp.send("Browser.setWindowBounds", { windowId, bounds: { left, top: 0, width, height: screenH, windowState: "normal" } });
}

async function openTraveller(browser: Browser, title: string, name: string, slot: Slot) {
  const context = await browser.newContext();
  const page = await context.newPage();
  if (demo) await placeWindow(page, slot);
  await page.goto("/");
  const t = new Traveller(page, name, title);
  await t.banner("Opens the booking app");
  return t;
}

// open launches independent browser windows (own context each) and closes them after the test.
export const test = base.extend<{ open: Open }>({
  open: async ({ browser }, use, info) => {
    const opened: Traveller[] = [];
    await use(async (name, slot = "full") => {
      const t = await openTraveller(browser, info.title, name, slot);
      opened.push(t);
      return t;
    });
    if (demo) await opened[0]?.page.waitForTimeout(1500);
    for (const t of opened) {
      await info.attach(`${t.name} final screen`, { body: await t.page.screenshot(), contentType: "image/png" });
      await t.page.context().close();
    }
  },
});
