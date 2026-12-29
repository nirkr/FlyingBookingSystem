// Local runner behind the Lab's "Run in browser" buttons: starts headed Playwright tests on this machine.
// Start it with `make runner`. Listens on 127.0.0.1 only, accepts calls from the app's origins only, runs an allowlist only.
import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

const PORT = Number(process.env.RUNNER_PORT ?? 9323);
const ORIGINS = new Set(["http://localhost:8080", "http://127.0.0.1:8080", "http://localhost:5173"]);
const GROUPS: Record<string, string[]> = {
  all: [],
};
const TESTS = ["S-01", "S-02", "S-03", "S-04", "S-05", "S-06", "S-07", "S-08"];
const LOG_LINES = 14;

interface Run { target: string; startedAt: string; exitCode: number | null; log: string[] }
interface Result { ok: boolean; seconds: number }
interface Status { busy: boolean; run: Run | null; groups: string[]; tests: string[]; results: Record<string, Result> }
// One list-reporter result line: "✓  1 spec/… › S-05 · … (18.5s)", "✘ … (1.1m)".
const RESULT = /^\s*([✓✘])\s+\d+\s.*›\s(S-\d\d) ·.*\((\d+(?:\.\d+)?)(ms|s|m)\)\s*$/;
const SECONDS: Record<string, number> = { ms: 0.001, s: 1, m: 60 };

let run: Run | null = null;
// results keeps each test's latest outcome across runs, so every card can show its own.
const results: Record<string, Result> = {};
let child: ChildProcess | null = null;
const listeners = new Set<ServerResponse>();

const status = (): Status => ({ busy: child !== null, run, groups: Object.keys(GROUPS), tests: TESTS, results });
const broadcast = () => { for (const res of listeners) res.write(`event: update\ndata: ${JSON.stringify(status())}\n\n`); };

// playwrightArgs maps an allowlisted target to Playwright arguments; anything else is refused.
function playwrightArgs(target: string): string[] | null {
  if (GROUPS[target]) return GROUPS[target];
  if (TESTS.includes(target)) return ["--grep", `${target} ·`];
  return null;
}

function start(target: string, args: string[]) {
  run = { target, startedAt: new Date().toISOString(), exitCode: null, log: [] };
  for (const t of target === "all" ? TESTS : [target]) delete results[t];
  child = spawn("npx", ["playwright", "test", ...args, "--reporter=list", "--output=test-results-runner"], {
    cwd: import.meta.dirname,
    env: { ...process.env, DEMO: "1", FORCE_COLOR: "0" },
  });
  const onData = (chunk: Buffer) => {
    const lines = chunk.toString().replace(/\x1b\[[0-9;]*m/g, "").split("\n").map((l) => l.trimEnd()).filter(Boolean);
    run!.log = [...run!.log, ...lines].slice(-LOG_LINES);
    for (const m of lines.map((l) => l.match(RESULT)).filter((m) => m !== null)) {
      results[m[2]] = { ok: m[1] === "✓", seconds: Number(m[3]) * SECONDS[m[4]] };
    }
    broadcast();
  };
  child.stdout!.on("data", onData);
  child.stderr!.on("data", onData);
  child.on("close", (code) => { run!.exitCode = code ?? 1; child = null; broadcast(); });
  broadcast();
}

function cors(req: IncomingMessage, res: ServerResponse): boolean {
  const origin = req.headers.origin ?? "";
  if (!ORIGINS.has(origin)) return false;
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Private-Network", "true");
  res.setHeader("Vary", "Origin");
  return true;
}

function send(res: ServerResponse, code: number, body: unknown) {
  res.writeHead(code, { "Content-Type": "application/json" }).end(JSON.stringify(body));
}

async function readJSON(req: IncomingMessage): Promise<{ target?: string }> {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  try { return JSON.parse(raw || "{}"); } catch { return {}; }
}

createServer(async (req, res) => {
  if (!cors(req, res)) return send(res, 403, { error: "origin not allowed" });
  const path = new URL(req.url ?? "/", "http://x").pathname;
  if (req.method === "OPTIONS") {
    res.writeHead(204, { "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Allow-Headers": "Content-Type" }).end();
    return;
  }
  if (req.method === "GET" && path === "/events") {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    listeners.add(res);
    res.write(`event: update\ndata: ${JSON.stringify(status())}\n\n`);
    const ping = setInterval(() => res.write(": ping\n\n"), 15_000);
    req.on("close", () => { clearInterval(ping); listeners.delete(res); });
    return;
  }
  if (req.method === "POST" && path === "/run") {
    if (child) return send(res, 409, { error: `already running ${run?.target}` });
    const { target = "" } = await readJSON(req);
    const args = playwrightArgs(target);
    if (!args) return send(res, 400, { error: `unknown target ${target}` });
    start(target, args);
    return send(res, 202, status());
  }
  if (req.method === "POST" && path === "/stop") {
    child?.kill("SIGTERM");
    return send(res, 202, status());
  }
  send(res, 404, { error: "not found" });
}).listen(PORT, "127.0.0.1", () => console.log(`test runner on http://127.0.0.1:${PORT} (Lab → Browser tests)`));
