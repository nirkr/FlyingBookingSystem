// Records a short user-journey demo of the booking UI into docs/media/. Run: node e2e/video/record.mts
import { chromium, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const BASE = process.env.BASE_URL ?? "http://localhost:8080";
const FFMPEG = process.env.FFMPEG ?? "/opt/homebrew/bin/ffmpeg";
const W = 1280, H = 800;
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), "../../docs/media");
const RAW = join(tmpdir(), `skyhold-demo-${Date.now()}`);
const TO = "LHR";
const FLIGHT_NO = process.env.DEMO_FLIGHT ?? "LY 317";

const iso = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(BASE + path, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

type Seats = Record<string, { status: string }>;
interface Flight { id: string; number: string }

// pickSeats finds a free pair side by side (B+C) in the front rows plus a free neighbour (A) for the rival.
async function pickSeats(flightId: string) {
  const { seats } = await api<{ seats: Seats }>("GET", `/api/flights/${flightId}/seats`);
  const free = (s: string) => seats[s]?.status === "AVAILABLE";
  for (let row = 3; row <= 12; row++) for (const [a, b, rival] of [["B", "C", "A"], ["E", "D", "F"]]) {
    if (free(`${row}${a}`) && free(`${row}${b}`) && free(`${row}${rival}`)) return { mine: [`${row}${a}`, `${row}${b}`], rival: `${row}${rival}` };
  }
  throw new Error("no free seat trio in rows 3–12");
}

// caption shows a short on-page banner, styled like the e2e banner, kept out of role queries by a closed shadow root.
async function caption(page: Page, head: string, text: string) {
  await page.evaluate(([head, text]) => {
    const w = window as unknown as { __cap?: ShadowRoot };
    if (!w.__cap) {
      const host = document.createElement("div");
      host.style.cssText = "position:fixed;left:16px;bottom:16px;z-index:2147483647;pointer-events:none;max-width:700px";
      document.body.appendChild(host);
      w.__cap = host.attachShadow({ mode: "closed" });
    }
    w.__cap.innerHTML = `<div style="background:rgba(15,23,42,.94);color:#fff;font:600 19px/1.4 system-ui,sans-serif;padding:12px 18px;border-radius:12px;box-shadow:0 8px 28px rgba(0,0,0,.35);border-left:6px solid #f59e0b"><div style="opacity:.7;font-size:13px;letter-spacing:.06em;text-transform:uppercase"></div><div></div></div>`;
    const [h, b] = w.__cap.querySelectorAll("div div");
    h.textContent = head;
    b.textContent = text;
  }, [head, text] as const);
}

const marks: { t: number; label: string }[] = [];
let t0 = 0;
const mark = (label: string) => marks.push({ t: (Date.now() - t0) / 1000, label });

async function main() {
  mkdirSync(OUT, { recursive: true });
  const tomorrow = iso(1);
  const flights = await api<Flight[]>("GET", `/api/flights?from=TLV&to=${TO}&dateFrom=${tomorrow}&dateTo=${tomorrow}`);
  const flight = flights.find((f) => f.number === FLIGHT_NO) ?? flights[flights.length - 1];
  const { mine, rival } = await pickSeats(flight.id);
  const open: string[] = [];

  const browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, recordVideo: { dir: RAW, size: { width: W, height: H } } });
  await context.addInitScript(() => localStorage.setItem("trace", "on"));
  const page = await context.newPage();
  t0 = Date.now();
  const orderIds: string[] = [];
  page.on("response", async (r) => {
    if (r.request().method() === "POST" && r.url().endsWith("/api/orders") && r.ok()) orderIds.push((await r.json()).orderId);
  });
  const seat = (id: string) => page.locator(`button[title^="${id} · "]`);
  const btn = (name: RegExp) => page.getByRole("button", { name });
  const pause = (ms: number) => page.waitForTimeout(ms);
  // Front rows on top: the picked seats and the rival sit in rows 3–12.
  const showSeatMap = () => page.locator(".seatmap").evaluate((e) => e.scrollIntoView({ block: "start", behavior: "smooth" }));
  // Moves the mouse to the target first, so the viewer sees where the click lands.
  const click = async (loc: ReturnType<Page["locator"]>, wait = 500) => {
    await loc.scrollIntoViewIfNeeded();
    await loc.hover();
    await pause(250);
    await loc.click();
    await pause(wait);
  };

  try {
    await page.goto(BASE);
    await page.getByText(/of \d+ flight/).waitFor();
    mark("start");
    await caption(page, "1 · Search", `Tel Aviv → London, 2 passengers`);
    await pause(1200);
    await page.getByRole("combobox", { name: "Passengers" }).selectOption("2");
    await pause(500);
    await click(btn(/search flights/i), 1200);

    mark("filters");
    await caption(page, "1 · Search", "Filter by date and departure time");
    await click(page.locator(".date-chip").nth(1), 900);
    await click(page.locator(".chips .chip", { hasText: "Afternoon" }), 1300);
    await click(page.getByRole("listitem").filter({ hasText: flight.number }).getByRole("button", { name: "Select" }), 300);
    await seat("1A").waitFor();

    mark("seatmap");
    await caption(page, "2 · Seat map", "Live map: legend, free / held / booked counts");
    await showSeatMap();
    await pause(3500);
    await caption(page, "2 · Seat map", `Pick 2 seats: ${mine.join(" + ")}`);
    for (const s of mine) await click(seat(s), 600);
    await pause(500);

    mark("rival");
    await caption(page, "2 · Seat map", `Another traveller grabs ${rival} — it turns amber live`);
    await pause(700);
    const other = await api<{ orderId: string }>("POST", "/api/orders", { flightId: flight.id });
    open.push(other.orderId);
    await api("PUT", `/api/orders/${other.orderId}/seats`, { seats: [rival] });
    await pause(3500);

    mark("hold");
    await caption(page, "3 · Hold", "Hold seats → Temporal workflow starts a 15-min timer");
    await click(btn(/^hold .* continue$/i), 300);
    await page.getByRole("heading", { name: /review/i }).waitFor();
    await pause(900);
    mark("review");
    await caption(page, "3 · Review", "Live countdown · Start over releases the seats");
    await page.getByRole("timer").hover();
    await pause(2200);
    await page.locator(".start-over").hover();
    await pause(2000);

    await click(btn(/continue to payment/i), 400);
    mark("trace");
    await caption(page, "4 · Payment", "Admin trace: what the workflow is doing");
    await click(page.locator(".trace-pill"), 1400);
    await caption(page, "4 · Payment", "Code 00000 always declines");
    await page.getByLabel(/payment code/i).pressSequentially("00000", { delay: 120 });
    await pause(400);
    await click(btn(/^pay\b/i), 300);
    mark("declined");
    await caption(page, "4 · Payment", "Retried 3× within the 10 s budget…");
    await page.getByRole("heading", { name: /payment failed/i }).waitFor({ timeout: 30_000 });
    mark("failed");
    await caption(page, "4 · Payment", "Declined 3× → order failed, seats released");
    await pause(4500);

    mark("retry");
    await caption(page, "5 · Try again", "Same flight, same seats");
    await click(btn(/search again/i), 700);
    await click(page.locator(".date-chip").nth(1), 600);
    await click(page.getByRole("listitem").filter({ hasText: flight.number }).getByRole("button", { name: "Select" }), 300);
    await seat("1A").waitFor();
    await showSeatMap();
    await pause(700);
    for (const s of mine) await click(seat(s), 500);
    await pause(400);
    await click(btn(/^hold .* continue$/i), 300);
    await page.getByRole("heading", { name: /review/i }).waitFor();
    await pause(600);
    await click(btn(/continue to payment/i), 300);
    await click(page.locator(".trace-pill"), 500);
    await caption(page, "5 · Pay", "Valid code 12345");
    await page.getByLabel(/payment code/i).pressSequentially("12345", { delay: 100 });
    await pause(300);
    await click(btn(/^pay\b/i), 300);
    await page.getByRole("heading", { name: /booked/i }).waitFor({ timeout: 30_000 });
    mark("booked");
    await caption(page, "5 · Booked", "Validate ✓ → ChargeUser → FlightConfirmSeats");
    await pause(5500);
    mark("end");
  } finally {
    for (const id of open) await api("POST", `/api/orders/${id}/cancel`).catch(() => {});
    await context.close();
    await browser.close();
  }

  const raw = join(RAW, readdirSync(RAW).find((f) => f.endsWith(".webm"))!);
  const start = marks[0].t - 0.3;
  const end = marks[marks.length - 1].t;
  const mp4 = join(OUT, "demo.mp4");
  execFileSync(FFMPEG, ["-y", "-loglevel", "error", "-ss", start.toFixed(2), "-to", end.toFixed(2), "-i", raw,
    "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-preset", "slow", "-crf", "24", "-tune", "stillimage",
    "-movflags", "+faststart", "-an", mp4]);
  const at = (label: string) => marks.find((m) => m.label === label)!.t - start;
  execFileSync(FFMPEG, ["-y", "-loglevel", "error", "-ss", (at("end") - 1).toFixed(2), "-i", mp4, "-frames:v", "1", join(OUT, "demo-poster.png")]);
  rmSync(RAW, { recursive: true, force: true });

  console.log(`flight ${flight.number} (${flight.id}), seats ${mine.join(", ")}, rival ${rival}`);
  console.log(`orders: ${orderIds.join(", ")}; rival order cancelled: ${open.join(", ")}`);
  for (const m of marks) console.log(`${(m.t - start).toFixed(1).padStart(5)} s  ${m.label}`);
  console.log(`${mp4}  ${(statSync(mp4).size / 1e6).toFixed(2)} MB`);
}

main().catch((e) => { console.error(e); process.exit(1); });
