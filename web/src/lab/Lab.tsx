import { useCallback, useState } from "react";
import { api, errorMessage } from "../api";
import { addDays, day, today } from "../format";
import type { Flight } from "../types";
import { useAsync } from "../useAsync";
import { useLocalFlag } from "../useLocalFlag";
import { Probe, type LogLine } from "./probe";
import { scenarios, type Scenario } from "./scenarios";
import { TestRunner } from "./TestRunner";

type Status = "idle" | "running" | "pass" | "fail";
interface Result {
  status: Status;
  lines: LogLine[];
}

// pickFlight takes a random TLV→LHR flight in the next month, so runs don't fill one seat map.
async function pickFlight(): Promise<Flight> {
  const flights = await api.search({ from: "TLV", to: "LHR", dateFrom: addDays(today(), 1), dateTo: addDays(today(), 30), passengers: 1 });
  return flights[Math.floor(Math.random() * flights.length)];
}

export function Lab() {
  const [trace, setTrace] = useLocalFlag("trace");
  const flight = useAsync(pickFlight, "lab-flight");
  const [results, setResults] = useState<Record<string, Result>>({});
  const running = Object.values(results).some((r) => r.status === "running");

  const run = useCallback(async (s: Scenario, flightId: string) => {
    const set = (patch: (r: Result) => Result) =>
      setResults((all) => ({ ...all, [s.id]: patch(all[s.id] ?? { status: "idle", lines: [] }) }));
    set(() => ({ status: "running", lines: [] }));
    const probe = new Probe(flightId, (line) => set((r) => ({ ...r, lines: [...r.lines, line] })));
    try {
      await s.run(probe);
    } catch (e) {
      probe.check(errorMessage(e), false);
    }
    set((r) => ({ ...r, status: probe.failed ? "fail" : "pass" }));
  }, []);

  const runAll = async (flightId: string) => {
    for (const s of scenarios) await run(s, flightId);
  };

  if (!flight.data) return <p className="muted center">{flight.error ?? "Picking a flight…"}</p>;
  const f = flight.data;
  return (
    <div className="stack">
      <div className="card lab-head">
        <div className="card-head">
          <h2>Lab: real scenarios against this stack</h2>
          <p className="muted">
            Each run calls the Go server, which drives Temporal and the worker. Flight {f.number} · {day(f.departsAt)} · {f.origin}→{f.destination}.
            Sandbox codes: <code>00000</code> always declines, <code>99999</code> never answers.
          </p>
          <label className="trace-toggle">
            <input type="checkbox" checked={trace} onChange={(e) => setTrace(e.target.checked)} />
            Show the workflow trace panel while booking (admin)
          </label>
        </div>
        <button className="primary" disabled={running} onClick={() => runAll(f.id)}>Run all</button>
      </div>
      <TestRunner />
      <div className="lab-grid">
        {scenarios.map((s) => {
          const r = results[s.id];
          const status = r?.status ?? "idle";
          return (
            <section key={s.id} className={`card lab-card ${status}`}>
              <div className="lab-title">
                <h3>{s.title}</h3>
                <span className={`badge ${status}`}>{r?.status ?? "ready"}</span>
              </div>
              <p className="muted small">{s.proves}</p>
              <button disabled={running} onClick={() => run(s, f.id)}>Run</button>
              {r && r.lines.length > 0 && (
                <ol className="log">
                  {r.lines.map((l, i) => (
                    <li key={i} className={l.kind + (l.ok === false ? " bad" : "")}>
                      <span className="at">{l.at.toFixed(1)}s</span>
                      {l.kind === "check" ? (l.ok ? "✓ " : "✗ ") : ""}
                      {l.text}
                      {l.link && <> · <a href={l.link} target="_blank" rel="noreferrer">history</a></>}
                    </li>
                  ))}
                </ol>
              )}
            </section>
          );
        })}
        <section className="card lab-card idle">
          <div className="lab-title"><h3>Worker outage</h3><span className="badge idle">manual</span></div>
          <p className="muted small">Proves state survives the worker: it lives in Temporal's history.</p>
          <ol className="steps small">
            <li><code>docker compose stop worker</code></li>
            <li>Run Happy path: it waits at the first seat hold</li>
            <li><code>docker compose start worker</code>: the run continues and passes</li>
          </ol>
        </section>
      </div>
    </div>
  );
}
