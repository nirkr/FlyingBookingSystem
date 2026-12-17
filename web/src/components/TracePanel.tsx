import { useEffect, useRef, useState } from "react";
import { api, temporalLink } from "../api";
import type { Trace } from "../types";
import { useEventStream } from "../useEventStream";

const isFinalTrace = (t: Trace) => t.final;
const time = (iso: string) => iso.slice(11, 23);

// Admin-only, collapsible log of what the order workflow does: holds, timers, each payment attempt.
export function TracePanel({ orderId, onHide }: { orderId: string; onHide: () => void }) {
  const [open, setOpen] = useState(false);
  const { data, error } = useEventStream<Trace>(api.orderTraceUrl(orderId), isFinalTrace);
  const list = useRef<HTMLOListElement>(null);
  const entries = data?.entries ?? [];

  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [entries.length, open]);

  if (!open) {
    return <button className="trace-pill" onClick={() => setOpen(true)}>Trace · {entries.length}</button>;
  }
  return (
    <section className="trace" aria-label="Workflow trace">
      <header>
        <b>Workflow trace</b>
        <a href={temporalLink(orderId)} target="_blank" rel="noreferrer">Temporal UI ↗</a>
        <button className="link" onClick={() => setOpen(false)}>Collapse</button>
        <button className="link" onClick={onHide}>Hide</button>
      </header>
      {error && <p className="trace-error">{error}</p>}
      <ol ref={list}>
        {entries.map((e, i) => (
          <li key={i} className={e.kind}><time>{time(e.at)}</time>{e.text}</li>
        ))}
      </ol>
    </section>
  );
}
