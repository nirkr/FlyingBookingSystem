import { useEffect, useState } from "react";
import { http, parseEvent } from "../api";

// The local runner started by `make runner` (e2e/runner.mts); it opens Chrome on this machine.
const RUNNER = "http://localhost:9323";

interface Run { target: string; startedAt: string; exitCode: number | null; log: string[] }
interface Status { busy: boolean; run: Run | null; groups: string[]; tests: string[] }

const GROUP_LABEL: Record<string, string> = { rules: "All spec rules", journeys: "All journeys" };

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

function outcome(run: Run | null, busy: boolean): { label: string; cls: string } {
  if (!run) return { label: "ready", cls: "idle" };
  if (busy) return { label: `running ${run.target}`, cls: "running" };
  return run.exitCode === 0 ? { label: `${run.target} passed`, cls: "pass" } : { label: `${run.target} failed`, cls: "fail" };
}

export function TestRunner() {
  const status = useRunner();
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

  if (!status) {
    return (
      <section className="card lab-runner">
        <div className="lab-title"><h3>Browser tests</h3><span className="badge idle">offline</span></div>
        <p className="muted small">Runs the Playwright e2e tests in a visible Chrome window on this machine. Start the runner, then this card comes alive: <code>make runner</code></p>
      </section>
    );
  }
  const { label, cls } = outcome(status.run, status.busy);
  return (
    <section className={`card lab-runner ${cls}`}>
      <div className="lab-title"><h3>Browser tests</h3><span className={`badge ${cls}`}>{label}</span></div>
      <p className="muted small">Opens Chrome on this machine and runs the Playwright test, slowed down, with a banner per step. J5 (worker outage) runs from the terminal only.</p>
      <div className="runner-row">
        {status.groups.map((g) => (
          <button key={g} className="primary" disabled={status.busy} onClick={() => post("/run", { target: g })}>{GROUP_LABEL[g] ?? g}</button>
        ))}
        {status.busy && <button onClick={() => post("/stop")}>Stop</button>}
      </div>
      <div className="runner-row">
        {status.tests.map((t) => (
          <button key={t} className="chip-btn" disabled={status.busy} onClick={() => post("/run", { target: t })}>{t}</button>
        ))}
      </div>
      {error && <p className="error small">{error}</p>}
      {status.run && status.run.log.length > 0 && <pre className="log runner-log">{status.run.log.join("\n")}</pre>}
    </section>
  );
}
