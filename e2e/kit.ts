import { test as base, expect, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { holdSeats, newOrder } from "./spec/api";

export { expect };

export const demo = !!process.env.DEMO;
const [screenW, screenH] = (process.env.DEMO_SCREEN ?? "1512x982").split("x").map(Number); // used only when DEMO_SCREEN is set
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
const shiftDay = (day: string, n: number) => isoDate(new Date(Date.parse(day) + n * 86_400_000));
// cardDay matches the flight card's date (web/src/format.ts day()).
const cardDay = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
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
  // split: a half-screen demo window; the seat step is zoomed to fit it (fitSeatStep).
  split = false;
  private steps = 0;

  // title is the test's name; the banner shows only its short head ("S-04 · Seat hold").
  constructor(readonly page: Page, readonly name: string, private readonly title: string) {
    page.on("response", async (res) => {
      if (res.request().method() === "POST" && res.url().endsWith("/api/orders") && res.ok()) this.track((await res.json()).orderId);
    });
  }

  private track(orderId: string) {
    this.orderId = orderId;
    base.info().annotations.push({ type: `${this.name}'s order (Temporal)`, description: `${TEMPORAL_UI}/namespaces/default/workflows/order-${orderId}` });
  }

  // step shows the action in the on-page banner and as a step in the HTML report.
  async step<T>(text: string, fn: () => Promise<T> = async () => undefined as T): Promise<T> {
    return base.step(`${this.name}: ${text}`, async () => {
      await this.banner(text);
      if (demo) await this.page.waitForTimeout(DEMO_PAUSE_MS);
      return fn();
    });
  }

  // banner: a small card at the bottom left with the test and the action now running; narrower in a half-screen window so it clears the seat map.
  async banner(text: string) {
    const who = `${this.name} · step ${++this.steps}`;
    await this.page.evaluate(([head, who, text]) => {
      // A closed shadow root keeps the banner out of Playwright's text and role queries.
      const w = window as unknown as { __e2eBanner?: ShadowRoot };
      if (!w.__e2eBanner) {
        const host = document.createElement("div");
        host.style.cssText = "position:fixed;left:12px;bottom:12px;z-index:2147483647;pointer-events:none;max-width:calc(100vw - 24px);transition:bottom .25s ease";
        document.body.appendChild(host);
        w.__e2eBanner = host.attachShadow({ mode: "closed" });
        // Never cover the app's trace panel (bottom right): sit above it whenever the two would overlap.
        setInterval(() => {
          const t = document.querySelector(".trace, .trace-pill")?.getBoundingClientRect();
          const overlaps = t && t.width > 0 && t.left < host.getBoundingClientRect().right + 12;
          host.style.bottom = overlaps ? `${innerHeight - t.top + 12}px` : "12px";
        }, 200);
      }
      const root = w.__e2eBanner;
      if (!root.childElementCount) root.innerHTML = `<style>
        .c{max-width:min(380px,calc(100vw - 24px),calc(50vw - 75px));background:rgba(15,23,42,.93);color:#fff;font:13px/1.4 system-ui,sans-serif;padding:10px 13px;border-radius:9px;box-shadow:0 4px 16px rgba(0,0,0,.3);border-left:4px solid #f59e0b;animation:up .35s ease-out}
        .h{font-weight:700;opacity:.8;font-size:12px}
        .n{margin-top:7px;padding-top:7px;border-top:1px solid rgba(255,255,255,.15)}
        .w{color:#fbbf24;font-size:12px;font-weight:600}.a{font-weight:600;font-size:14px;animation:in .35s ease-out}
        @keyframes up{from{opacity:0;transform:translateY(10px)}}@keyframes in{from{opacity:0;transform:translateX(-8px)}}
        </style><div class="c"><div class="h"></div><div class="n"><div class="w"></div><div class="a"></div></div></div>`;
      const set = (c: string, t: string) => { root.querySelector(`.${c}`)!.textContent = t; };
      set("h", head); set("w", who);
      // Replace the action node so its slide-in plays on every step.
      const a = root.querySelector(".a")!, fresh = a.cloneNode() as HTMLElement;
      fresh.textContent = text; a.replaceWith(fresh);
    }, [this.title.split(":")[0], who, text] as const);
  }

  // stopwatch: a top-left clock from the Pay click to the outcome; rows stamp trace lines in server time since `from`.
  async stopwatch(title: string, limit: number, from: string, marks: [string, string][]) {
    await this.page.evaluate(([title, limit, from, marks]) => {
      const host = document.createElement("div");
      host.style.cssText = "position:fixed;left:16px;top:76px;z-index:2147483647;pointer-events:none";
      document.body.appendChild(host);
      const root = host.attachShadow({ mode: "closed" });
      const scale = limit * 1.2;
      root.innerHTML = `<style>
        .c{width:270px;background:rgba(15,23,42,.95);color:#fff;font:13px/1.4 system-ui,sans-serif;padding:12px 14px;border-radius:10px;box-shadow:0 4px 16px rgba(0,0,0,.3);border-left:4px solid #38bdf8}
        .h{font-weight:700;opacity:.85}.t{font:700 34px/1.1 ui-monospace,monospace;margin:6px 0 2px;font-variant-numeric:tabular-nums}
        .t.over{color:#f87171}.t.done{color:#fbbf24}.s{font-size:12px;opacity:.7;margin-bottom:8px}
        .bar{position:relative;height:8px;background:rgba(255,255,255,.14);border-radius:4px;margin-bottom:20px}
        .bar i{position:absolute;left:0;top:0;bottom:0;background:#38bdf8;border-radius:4px}
        .bar b{position:absolute;top:-4px;bottom:-4px;width:2px;background:#f87171}
        .bar u{position:absolute;top:12px;transform:translateX(-50%);font-size:11px;text-decoration:none;color:#fca5a5}
        .k{font-size:11px;opacity:.6;margin-bottom:3px}
        ul{list-style:none;margin:0;padding:0}li{display:flex;justify-content:space-between;opacity:.4;padding:2px 0}
        li.on{opacity:1}li span{font-family:ui-monospace,monospace;font-weight:700}
        </style><div class="c"><div class="h"></div><div class="t">0.0 s</div><div class="s">waits for the Pay click</div>
        <div class="bar"><i></i><b style="left:${(100 * limit) / scale}%"></b><u style="left:${(100 * limit) / scale}%">${limit} s</u></div>
        <div class="k">Server time, from the first attempt</div><ul></ul></div>`;
      root.querySelector(".h")!.textContent = title;
      const clock = root.querySelector<HTMLElement>(".t")!, status = root.querySelector<HTMLElement>(".s")!, fill = root.querySelector<HTMLElement>(".bar i")!;
      const rows = marks.map(([, label]) => {
        const li = document.createElement("li");
        li.innerHTML = "<em></em><span>–</span>";
        li.querySelector("em")!.textContent = label;
        root.querySelector("ul")!.appendChild(li);
        return li;
      });
      let t0 = 0, done = false;
      const secs = () => (performance.now() - t0) / 1000;
      const show = (s: number) => {
        clock.textContent = `${s.toFixed(1)} s`;
        clock.classList.toggle("over", s > limit);
        fill.style.width = `${Math.min(100, (100 * s) / scale)}%`;
      };
      const frame = () => { if (!done) { show(secs()); requestAnimationFrame(frame); } };
      document.addEventListener("click", (e) => {
        if (t0 || !(e.target as Element).closest("button")?.textContent?.startsWith("Pay ")) return;
        t0 = performance.now();
        status.textContent = "running";
        frame();
      }, true);
      // Trace rows read "HH:MM:SS.mmm text"; ms of day is enough within one payment.
      const ms = (t: string) => { const [h, m, sec] = t.split(":").map(Number); return ((h * 60 + m) * 60 + sec) * 1000; };
      const seen = marks.map(() => false);
      const poll = setInterval(() => {
        if (!t0) return;
        const lines = [...document.querySelectorAll(".trace li")].map((li) => ({ at: ms(li.querySelector("time")?.textContent ?? "0:0:0"), text: li.textContent ?? "" }));
        const base = lines.find((l) => l.text.includes(from))?.at;
        if (base !== undefined) marks.forEach(([needle], i) => {
          const hit = lines.find((l) => l.text.includes(needle));
          if (seen[i] || !hit) return;
          seen[i] = true;
          rows[i].classList.add("on");
          rows[i].querySelector("span")!.textContent = `${((hit.at - base) / 1000).toFixed(1)} s`;
        });
        if (!done && [...document.querySelectorAll("h1,h2,h3")].some((h) => /payment failed|booked/i.test(h.textContent ?? ""))) {
          done = true;
          show(secs());
          clock.classList.add("done");
          status.textContent = "stopped: outcome on screen (includes network and UI time)";
        }
        if (done && seen.every(Boolean)) clearInterval(poll);
      }, 100);
    }, [title, limit, from, marks] as const);
  }

  // shortHold rewrites the UI's POST /api/orders to ask for a short hold (API minimum is 5 s).
  async shortHold(seconds: number) {
    await this.page.route("**/api/orders", async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      await route.continue({ postData: JSON.stringify({ ...route.request().postDataJSON(), holdSeconds: seconds }) });
    });
  }

  // selectFlight searches a 4-day window around the flight (day before to 2 days after), like a traveller would.
  async selectFlight(flight: Flight, passengers = 1) {
    const day = flight.departsAt.slice(0, 10);
    const [from, until] = [shiftDay(day, -1), shiftDay(day, 2)];
    await this.step(`Search ${flight.origin} → ${flight.destination}, ${from} to ${until}`, async () => {
      const p = this.page;
      await p.getByRole("combobox", { name: "From", exact: true }).selectOption(flight.origin);
      await p.getByRole("combobox", { name: "To", exact: true }).selectOption(flight.destination);
      await p.getByLabel("Earliest departure").fill(from);
      await p.getByLabel("Latest departure").fill(until);
      await p.getByRole("combobox", { name: "Passengers" }).selectOption(String(passengers));
      // A changed query refetches: wait for it so a stale list (other days) can't be clicked.
      const search = p.getByRole("button", { name: /search flights/i });
      if (!(await p.getByText(/search to update the flights/i).isVisible())) return search.click();
      await Promise.all([p.waitForResponse((r) => r.url().includes("/api/flights?") && r.url().includes(`dateTo=${until}`)), search.click()]);
    });
    // The same flight number flies every day, so match the card by date too ("Sat 2 Jan · LY 081").
    const label = `${cardDay(flight.departsAt)} · ${flight.number}`;
    await this.step(`Select ${label}`, async () => {
      const select = this.page.getByRole("listitem").filter({ hasText: label }).getByRole("button", { name: "Select" });
      await expect(select).toHaveCount(1);
      await select.click();
    });
    await expect(this.seat("1A")).toBeVisible();
    await this.fitSeatStep();
  }

  // fitSeatStep zooms the app (#root, not the demo overlay, so the cursor stays aligned) until the whole seat step fits the window, then scrolls to it.
  async fitSeatStep() {
    if (!this.split) return;
    await this.page.locator(".seatmap").evaluate((map) => {
      const root = document.getElementById("root")!;
      const card = map.closest(".card")!;
      // Zoom changes the layout width too, so converge in a few passes; 80 px spare for notices like "was just taken".
      for (let i = 0; i < 3; i++) {
        const zoom = Number(root.style.zoom || 1);
        root.style.zoom = String(Math.min(1, (zoom * (innerHeight - 80)) / card.getBoundingClientRect().height));
      }
      scrollBy(0, card.getBoundingClientRect().top - 8);
    });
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
      if (demo) await this.codeInput().pressSequentially(code, { delay: 90 });
      else await this.codeInput().fill(code);
      await this.payButton().click();
    });
  }

  // openAtPayment holds the seat via the API, then opens the app on the payment step (web/src/e2eResume.ts) with the trace open.
  async openAtPayment(request: APIRequestContext, flight: Flight, seat: string, holdSeconds?: number) {
    await this.step(`Setup via API: order on ${flight.number}, seat ${seat} held${holdSeconds ? ` (hold ${holdSeconds} s)` : ""}`, async () => {
      this.track(await newOrder(request, flight.id, holdSeconds));
      expect((await holdSeats(request, this.orderId!, [seat])).status()).toBe(200);
    });
    await this.step("Open the app straight on the payment step", async () => {
      await this.page.addInitScript((v) => sessionStorage.setItem("e2e-resume", v), JSON.stringify({ flight, orderId: this.orderId }));
      await this.page.reload();
      await expect(this.codeInput()).toBeVisible();
    });
    await this.step("Open the admin trace panel", () => this.showTrace());
  }

  // showTrace turns on the admin trace panel (Lab's "trace" flag) and expands it; needs an order.
  async showTrace() {
    await this.page.evaluate(() => {
      localStorage.setItem("trace", "on");
      window.dispatchEvent(new Event("local-flag"));
    });
    await this.expandTrace();
  }

  // collapseTrace folds the panel to its pill, so it can't cover the page's buttons in a narrow window.
  async collapseTrace() {
    await this.page.getByRole("region", { name: "Workflow trace" }).getByRole("button", { name: "Collapse" }).click();
  }

  async expandTrace() {
    await this.page.getByRole("button", { name: /^Trace · \d+/ }).click();
    await expect(this.traceLines().first()).toBeVisible();
  }

  // seatsReleased points at the trace line where the failed order frees its seats on the flight.
  async seatsReleased() {
    await this.step("Trace: seats released on the flight (FlightReleaseSeats)", async () => {
      if (await this.page.getByRole("button", { name: /^Trace · \d+/ }).isVisible()) await this.expandTrace();
      const line = this.traceLines().filter({ hasText: "FlightReleaseSeats succeeded" });
      await expect(line).toHaveCount(1);
      if (demo) {
        await glideTo(line);
        await this.page.waitForTimeout(1500);
      }
    });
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

// placeWindow puts a headed window on the left/right half (or full width) of one screen.
// The screen is measured once from the first window (DEMO_SCREEN=WxH overrides), so every window splits the same display.
type Area = { left: number; top: number; width: number; height: number };
let area: Area | undefined;
async function placeWindow(page: Page, slot: Slot) {
  area ??= process.env.DEMO_SCREEN
    ? { left: 0, top: 0, width: screenW, height: screenH }
    : await page.evaluate(() => {
      const s = screen as Screen & { availLeft: number; availTop: number };
      return { left: s.availLeft, top: s.availTop, width: s.availWidth, height: s.availHeight };
    });
  const half = Math.floor(area.width / 2);
  const left = area.left + (slot === "right" ? half : 0);
  const width = slot === "full" ? area.width : half;
  const cdp = await page.context().newCDPSession(page);
  const { windowId } = await cdp.send("Browser.getWindowForTarget");
  await cdp.send("Browser.setWindowBounds", { windowId, bounds: { windowState: "normal" } });
  await cdp.send("Browser.setWindowBounds", { windowId, bounds: { left, top: area.top, width, height: area.height } });
}

// Demo mode only: a visible cursor that reaches each target before the action happens.
// glideTo moves the real mouse to the element's centre and waits for the overlay to arrive; then the action runs.
const GLIDE_MS = 380;

async function glideTo(loc: Locator) {
  try {
    await loc.scrollIntoViewIfNeeded({ timeout: 5_000 });
    const b = await loc.boundingBox({ timeout: 5_000 });
    if (!b) return;
    await loc.page().mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await loc.evaluate((el) => el.dispatchEvent(new CustomEvent("e2e-target", { bubbles: true, composed: true })));
    await loc.page().waitForTimeout(GLIDE_MS);
  } catch {
    // Not there yet: the action itself waits for it and reports any failure.
  }
}

// glideBeforeActions wraps Locator's actions once, so every click, fill, type and select glides first.
let glidePatched = false;
function glideBeforeActions(page: Page) {
  if (glidePatched) return;
  glidePatched = true;
  const proto = Object.getPrototypeOf(page.locator("body")) as Record<string, (...args: unknown[]) => Promise<unknown>>;
  for (const name of ["click", "dblclick", "fill", "pressSequentially", "selectOption", "check", "uncheck"]) {
    const act = proto[name];
    proto[name] = async function (this: Locator, ...args: unknown[]) {
      await glideTo(this);
      return act.apply(this, args);
    };
  }
}

// demoCursor (runs in the page): draws the cursor at the real mouse position, a ripple on press,
// and a highlight around the element the next action targets. A closed shadow root keeps it out of queries.
function demoCursor() {
  addEventListener("DOMContentLoaded", () => {
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483646";
    document.documentElement.appendChild(host);
    const root = host.attachShadow({ mode: "closed" });
    root.innerHTML = `<style>
      .p{position:fixed;left:0;top:0;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;background:rgba(245,158,11,.35);border:2px solid #f59e0b;opacity:0;transition:transform .32s cubic-bezier(.22,.8,.3,1),opacity .2s}
      .r{position:fixed;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;border:2px solid #f59e0b;animation:r .38s ease-out forwards}
      .b{position:fixed;border:2px solid #f59e0b;border-radius:6px;box-shadow:0 0 0 4px rgba(245,158,11,.25);animation:f 1.1s ease-out forwards}
      @keyframes r{to{transform:scale(3.2);opacity:0}}@keyframes f{0%{opacity:0}15%{opacity:1}70%{opacity:1}100%{opacity:0}}@keyframes o{to{opacity:0}}
      </style><div class="p"></div>`;
    const dot = root.querySelector(".p") as HTMLElement;
    const add = (cls: string, css: string) => { const el = document.createElement("div"); el.className = cls; el.style.cssText = css; root.appendChild(el); setTimeout(() => el.remove(), 1200); };
    const boxes = () => root.querySelectorAll<HTMLElement>(".b");
    // The dot shows while it moves and clicks, then fades, so it never rests on a spot the page has since changed.
    let idle = 0;
    const fadeSoon = (ms: number) => { clearTimeout(idle); idle = window.setTimeout(() => { dot.style.opacity = "0"; }, ms); };
    addEventListener("mousemove", (e) => {
      dot.style.opacity = "1";
      dot.style.transform = `translate(${e.clientX}px,${e.clientY}px)`;
      fadeSoon(1200);
    }, true);
    addEventListener("mousedown", (e) => {
      add("r", `left:${e.clientX}px;top:${e.clientY}px`);
      boxes().forEach((b) => { b.style.animation = "o .3s ease-out forwards"; });
      fadeSoon(450);
    }, true);
    // Content scrolled under the overlay: drop what would now point at the wrong place.
    addEventListener("scroll", () => { dot.style.opacity = "0"; boxes().forEach((b) => b.remove()); }, { capture: true, passive: true });
    addEventListener("e2e-target", (e) => {
      const b = (e.target as Element).getBoundingClientRect();
      add("b", `left:${b.left - 4}px;top:${b.top - 4}px;width:${b.width + 8}px;height:${b.height + 8}px`);
    }, true);
  });
}

async function openTraveller(browser: Browser, title: string, name: string, slot: Slot, headed: boolean) {
  // E2E_VIDEO_DIR=path records each window to a .webm (any mode).
  const dir = process.env.E2E_VIDEO_DIR;
  const context = await browser.newContext(dir ? { recordVideo: { dir, size: { width: 1280, height: 800 } } } : {});
  if (demo) await context.addInitScript(demoCursor);
  const page = await context.newPage();
  if (demo) glideBeforeActions(page);
  const split = demo && slot !== "full";
  if (demo && headed) await placeWindow(page, slot); // headless windows can't be placed; resizing them clips the page
  await page.goto("/");
  const t = new Traveller(page, name, title);
  t.split = split;
  await t.banner("Opens the booking app");
  return t;
}

// open launches independent browser windows (own context each) and closes them after the test.
export const test = base.extend<{ open: Open }>({
  open: async ({ browser }, use, info) => {
    const opened: Traveller[] = [];
    await use(async (name, slot = "full") => {
      const t = await openTraveller(browser, info.title, name, slot, info.project.use.headless === false);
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
