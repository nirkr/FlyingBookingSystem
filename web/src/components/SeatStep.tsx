import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { money, plural } from "../format";
import type { Flight, FlightState, OrderState, SeatID } from "../types";
import type { Run } from "../useAction";
import { useEventStream } from "../useEventStream";
import { isPickable, SeatMap, seatPosition } from "./SeatMap";
import { Card, StepFooter } from "./ui";

interface Props {
  flight: Flight;
  passengers: number;
  order: OrderState | null;
  orderId: string | null;
  busy: boolean;
  run: Run;
  onOrder: (orderId: string) => void;
  onReply: (state: OrderState) => void;
  onBack?: () => void;
  onNext: () => void;
}

const sameSeats = (a: SeatID[], b: SeatID[]) => a.length === b.length && a.every((s) => b.includes(s));

export function SeatStep({ flight, passengers, order, orderId, busy, run, onOrder, onReply, onBack, onNext }: Props) {
  const seatMap = useEventStream<FlightState>(api.seatEventsUrl(flight.id));
  const [selected, setSelected] = useState<SeatID[]>(order?.seats ?? []);
  // A seat someone else grabs drops out of the pick live, before the server would reject it.
  const picked = useMemo(() => selected.filter((id) => isPickable(seatMap.data, id, orderId)), [selected, seatMap.data, orderId]);
  const lost = useMemo(() => selected.filter((id) => !picked.includes(id)), [selected, picked]);
  const held = order?.seats ?? [];

  // Latest pickable set, read by a stable toggle so memoized seats don't re-render on every pick.
  const pickedRef = useRef(picked);
  useEffect(() => { pickedRef.current = picked; }, [picked]);

  // At the passenger limit a new pick replaces the oldest one.
  const toggle = useCallback((seat: SeatID) => {
    const cur = pickedRef.current;
    setSelected(cur.includes(seat) ? cur.filter((s) => s !== seat) : [...cur, seat].slice(-passengers));
  }, [passengers]);

  const proceed = async () => {
    const ok = await run(async () => {
      const id = orderId ?? (await api.createOrder(flight.id)).orderId;
      onOrder(id);
      if (!sameSeats(picked, held)) onReply(await api.holdSeats(id, picked));
    });
    if (ok) onNext();
  };

  const missing = passengers - picked.length;
  const subtitle = held.length
    ? "Changing seats restarts your 15-minute hold."
    : "Seats are held for 15 minutes once you continue. The map updates live.";
  return (
    <Card title={`Choose ${plural(passengers, "seat")}`} subtitle={subtitle}>
      {seatMap.error && <div className="error">{seatMap.error}</div>}
      <SeatMap flight={flight} seats={seatMap.data} orderId={orderId} selected={picked} editable={!busy} onToggle={toggle} />
      {lost.length > 0 && <div className="warn">{lost.join(", ")} was just taken by another traveller. Pick another seat.</div>}
      <div className="picks">
        {Array.from({ length: passengers }, (_, i) => picked[i]).map((id, i) => id ? (
          <span key={i} className="pick">
            Passenger {i + 1} · <b>{id}</b> <span className="muted">{seatPosition(flight, id)}</span>
            <button className="link" disabled={busy} aria-label={`Remove ${id}`} onClick={() => toggle(id)}>✕</button>
          </span>
        ) : (
          <span key={i} className="pick empty">Passenger {i + 1} · pick a seat</span>
        ))}
        <span className="pick-total">{picked.length} × {money(flight.price)} = <b>{money(flight.price * picked.length)}</b></span>
      </div>
      <StepFooter onBack={onBack} busy={busy} onNext={proceed} nextDisabled={missing !== 0}
        nextLabel={missing > 0 ? `Pick ${plural(missing, "more seat")}` : `Hold ${picked.join(", ")} & continue`} />
    </Card>
  );
}
