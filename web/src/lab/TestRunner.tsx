import { useEffect, useState } from "react";
import { http, parseEvent } from "../api";
import { useLocalFlag } from "../useLocalFlag";

// The local runner started by `make runner` (e2e/runner.mts); it opens Chrome on this machine.
const RUNNER = "http://localhost:9323";

interface Run { target: string; startedAt: string; exitCode: number | null; log: string[] }
interface Result { ok: boolean; seconds: number }
interface Status { busy: boolean; run: Run | null; groups: string[]; tests: string[]; results: Record<string, Result> }
type State = "idle" | "queued" | "running" | "pass" | "fail";
interface Shown { state: State; label: string }

const GROUPS = [
  { title: "In the browser · S-01–S-05", about: "Opens Chrome; watch each step on screen.", browser: true },
  { title: "Behind the scenes · S-06–S-08", about: "REST API only; no window opens.", browser: false },
];

const TESTS: Record<string, { title: string; about: string[]; window: string; browser: boolean }> = {
  "S-01": { title: "Happy path", about: ["Family of 3, adjacent seats, total 3 × fare", "Countdown, Paying, Booked update live", "Second Pay or cancel → 409"], window: "1 window", browser: true },
  "S-02": { title: "Payment declined 3×", about: ["Code 00000 declines 3 attempts", "PAYMENT_FAILED, seat released"], window: "1 window", browser: true },
  "S-03": { title: "Payment timeout: 10 s budget", about: ["Code 99999 hangs: each attempt cut at 3 s", "Gives up at 10 s, seat released", "Mid-payment: seat change, cancel → 409"], window: "1 window", browser: true },
  "S-04": { title: "Seat holding & release", about: ["Short hold (16 s)", "Seat change halfway restarts the timer", "Expires; Bob sees the seat free, takes it", "Late Pay → 410"], window: "Alice + Bob", browser: true },
  "S-05": { title: "Seat race: two buyers, one seat", about: ["Alice holds the seat Bob picked", "Bob told live it's taken", "Alice cancels; Bob gets the seat"], window: "Alice + Bob", browser: true },
  "S-06": { title: "Payment code: 5 digits only", about: ["9 bad codes → 400, gateway never called", "12345 accepted"], window: "", browser: false },
  "S-07": { title: "Gateway decline rate (~15%)", about: ["10 payments, declines counted from history", "Reports the rate; status matches history"], window: "", browser: false },
  "S-08": { title: "Concurrent holds: one owner per seat", about: ["50 orders, one seat: one 200, 49 × 409", "Overlapping seat pairs: all or nothing"], window: "", browser: false },
};

// useRunner follows the runner's SSE status; null while the runner is offline.
function useRunner(): Status | null {
  const [status, setStatus] = useState<Status | null>(null);
  useEffect(() => {
    const source = new EventSource(`${RUNNER}/events`);
    source.addEventListener("update", (e) => setStatus(parseEvent<Status>(e)));
    source.onerror = () => setStatus(null);
    return () => source.close();
  }, []);
  return status;
}

const inRun = (run: Run | null, id: string) => !!run && (run.target === id || run.target === "all");

// shown picks what one card says: its latest result, or where the current run is with it.
function shown(status: Status | null, id: string): Shown {
  const r = status?.results[id];
  if (r) return r.ok ? { state: "pass", label: `passed · ${Math.round(r.seconds)} s` } : { state: "fail", label: "failed" };
  if (!status || !inRun(status.run, id)) return { state: "idle", label: "" };
  if (status.busy) {
    const next = status.tests.find((t) => inRun(status.run, t) && !status.results[t]);
    return next === id ? { state: "running", label: "running…" } : { state: "queued", label: "queued" };
  }
  // The run ended without a result line for this test: a setup error, or Stop.
  return status.run?.target === id && status.run.exitCode !== 0 ? { state: "fail", label: "failed" } : { state: "idle", label: "" };
}

// summary is the header badge: what is running, or how the last run ended.
function summary(status: Status): Shown | null {
  const { run, busy, tests, results } = status;
  if (!run) return null;
  const mine = tests.filter((t) => inRun(run, t));
  const done = mine.filter((t) => results[t]).length;
  const failed = mine.filter((t) => results[t] && !results[t].ok).length;
  if (busy) return { state: "running", label: run.target === "all" ? `running · ${done} of ${mine.length} done` : `running ${run.target}` };
  if (failed || run.exitCode !== 0) return { state: "fail", label: `${failed || 1} failed` };
  return { state: "pass", label: run.target === "all" ? `all ${done} passed` : `${run.target} passed` };
}

function ErrorLog({ run }: { run: Run }) {
  return (
    <details className="run-error">
      <summary>Show error</summary>
      <pre className="log runner-log">{run.log.join("\n")}</pre>
    </details>
  );
}

function TestCard({ id, status, onRun }: { id: string; status: Status | null; onRun: () => void }) {
  const info = TESTS[id];
  const { state, label } = shown(status, id);
  return (
    <section className={`card lab-card ${state}`}>
      <div className="lab-title">
        <h3><span className="test-id">{id}</span>{info?.title ?? id}</h3>
        {label && <span className={`badge ${state}`}>{label}</span>}
      </div>
      <ul className="test-points muted small">{info?.about.map((a) => <li key={a}>{a}</li>)}</ul>
      <div className="lab-card-foot">
        <button disabled={!status || status.busy} onClick={onRun}>Run</button>
        <span className="muted small">{info?.window}</span>
        {state === "fail" && status?.run && inRun(status.run, id) && <ErrorLog run={status.run} />}
      </div>
    </section>
  );
}

export function TestRunner() {
  const status = useRunner();
  const [trace, setTrace] = useLocalFlag("trace");
  const [error, setError] = useState<string | null>(null);

  const post = async (path: string, body?: unknown) => {
    setError(null);
    try {
      const res = await http<{ error?: string }>("POST", `${RUNNER}${path}`, body);
      if (res.status >= 400) setError(res.body.error ?? `runner answered ${res.status}`);
    } catch {
      setError("runner not reachable: make runner");
    }
  };

  const busy = status?.busy ?? false;
  const tests = status?.tests ?? Object.keys(TESTS);
  const head = status && summary(status);
  return (
    <div className="stack">
      <div className="card lab-head">
        <div className="card-head">
          <div className="lab-title">
            <h2>Lab: end-to-end tests</h2>
            {head && <span className={`badge ${head.state}`}>{head.label}</span>}
          </div>
          <p className="muted">
            {status
              ? "Real tests against the running stack. Run one, or all 8 in a row."
              : <>The runner is offline. Start it in a terminal: <code>make runner</code></>}
          </p>
          {error && <p className="error small">{error}</p>}
        </div>
        <div className="runner-row">
          {busy && <button onClick={() => post("/stop")}>Stop</button>}
          <button className="primary" disabled={busy || !status} onClick={() => post("/run", { target: "all" })}>Run all</button>
        </div>
      </div>
      {GROUPS.map((g) => (
        <section key={g.title} className="stack lab-group">
          <div className="card-head">
            <h3>{g.title}</h3>
            <p className="muted small">{g.about}</p>
          </div>
          <div className="lab-grid">
            {tests.filter((t) => TESTS[t]?.browser === g.browser).map((t) => (
              <TestCard key={t} id={t} status={status} onRun={() => post("/run", { target: t })} />
            ))}
          </div>
        </section>
      ))}
      <label className="trace-toggle muted">
        <input type="checkbox" checked={trace} onChange={(e) => setTrace(e.target.checked)} />
        Show the live workflow trace when booking by hand (tests turn it on themselves)
      </label>
    </div>
  );
}
