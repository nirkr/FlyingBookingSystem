import { useEffect, useState } from "react";
import { http, parseEvent } from "../api";
import { useLocalFlag } from "../useLocalFlag";

// The local runner started by `make runner` (e2e/runner.mts); it opens Chrome on this machine.
const RUNNER = "http://localhost:9323";

interface Run { target: string; startedAt: string; exitCode: number | null; log: string[] }
interface Status { busy: boolean; run: Run | null; groups: string[]; tests: string[] }
type State = "idle" | "running" | "pass" | "fail";

const GROUPS = [
  { title: "In the browser · S-01–S-05", about: "Opens Chrome and books like a traveller, with a banner per step. Watch the screen.", browser: true },
  { title: "Behind the scenes · S-06–S-08", about: "Calls the REST API directly; no window opens. The result shows in the card's log.", browser: false },
];

const TESTS: Record<string, { title: string; about: string; window: string; browser: boolean }> = {
  "S-01": { title: "Happy path", about: "A family of 3 books seats side by side on a busy flight. Countdown, Paying… and Booked arrive live, no reload.", window: "1 window", browser: true },
  "S-02": { title: "Payment declined 3×", about: "Code 00000: attempts 1, 2, 3 declined in the trace, then PAYMENT_FAILED and the seat frees.", window: "1 window", browser: true },
  "S-03": { title: "Payment gives up at 10 s", about: "Code 99999 hangs the gateway: each attempt is cut at 3 s, it gives up at 10 s. The hold can't expire mid-payment.", window: "1 window", browser: true },
  "S-04": { title: "Hold timer: reset, then expiry", about: "Alice changes seat halfway, so the timer restarts. Then it runs out and Bob sees the seat free, live.", window: "Alice + Bob", browser: true },
  "S-05": { title: "Seat race", about: "Alice holds the seat Bob picked; Bob is told live it was taken. Alice starts over and Bob gets it.", window: "Alice + Bob", browser: true },
  "S-06": { title: "Only 5-digit codes", about: "Nine bad codes get 400; only 12345 reaches the gateway.", window: "", browser: false },
  "S-07": { title: "~15% of attempts decline", about: "Ten payments; declines are counted from the workflow history.", window: "", browser: false },
  "S-08": { title: "Parallel holds under load", about: "12 orders grab one seat: one 200, eleven 409. Seat pairs are all or nothing.", window: "", browser: false },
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

function stateOf(run: Run | null, busy: boolean, target: string): State {
  if (run?.target !== target) return "idle";
  if (busy) return "running";
  return run.exitCode === 0 ? "pass" : "fail";
}

function TestCard({ id, run, busy, offline, onRun }: { id: string; run: Run | null; busy: boolean; offline: boolean; onRun: () => void }) {
  const info = TESTS[id];
  const state = stateOf(run, busy, id);
  return (
    <section className={`card lab-card ${state}`}>
      <div className="lab-title">
        <h3><span className="test-id">{id}</span>{info?.title ?? id}</h3>
        <span className={`badge ${state}`}>{state === "idle" ? "ready" : state}</span>
      </div>
      <p className="muted small">{info?.about}</p>
      <div className="lab-card-foot">
        <button disabled={busy || offline} onClick={onRun}>Run</button>
        <span className="muted small">{info?.window}</span>
      </div>
      {state !== "idle" && run && run.log.length > 0 && <pre className="log runner-log">{run.log.join("\n")}</pre>}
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
  const run = status?.run ?? null;
  const allState = stateOf(run, busy, "all");
  const tests = status?.tests ?? Object.keys(TESTS);
  return (
    <div className="stack">
      <div className="card lab-head">
        <div className="card-head">
          <h2>Lab: end-to-end tests</h2>
          <p className="muted">
            {status
              ? "Real tests against the running stack. Run one, or all 8 in a row."
              : <>The runner is offline. Start it in a terminal: <code>make runner</code></>}
          </p>
          <label className="trace-toggle">
            <input type="checkbox" checked={trace} onChange={(e) => setTrace(e.target.checked)} />
            Show the workflow trace panel while booking (admin)
          </label>
          {error && <p className="error small">{error}</p>}
        </div>
        <div className="runner-row">
          {busy && <button onClick={() => post("/stop")}>Stop</button>}
          <button className="primary" disabled={busy || !status} onClick={() => post("/run", { target: "all" })}>Run all</button>
        </div>
      </div>
      {allState !== "idle" && run && run.log.length > 0 && <pre className={`card log runner-log ${allState}`}>{run.log.join("\n")}</pre>}
      {GROUPS.map((g) => (
        <section key={g.title} className="stack lab-group">
          <div className="card-head">
            <h3>{g.title}</h3>
            <p className="muted small">{g.about}</p>
          </div>
          <div className="lab-grid">
            {tests.filter((t) => TESTS[t]?.browser === g.browser).map((t) => (
              <TestCard key={t} id={t} run={run} busy={busy} offline={!status} onRun={() => post("/run", { target: t })} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
