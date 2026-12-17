import { useEffect, useRef } from "react";
import { clock } from "../format";
import type { SeatID } from "../types";
import { useCountdown } from "../useCountdown";

interface Props {
  held: SeatID[];
  expiresAt?: string;
  confirming: boolean;
  busy: boolean;
  onStartOver: () => void;
  onKeep: () => void;
  onRelease: () => void;
}

const URGENT_SECONDS = 60;

// Page-level actions above the step: the live hold countdown and Start over, with a release confirm.
export function TripBar({ held, expiresAt, confirming, busy, onStartOver, onKeep, onRelease }: Props) {
  return (
    <div className="trip-bar">
      {held.length > 0 && expiresAt && <HoldTimer seats={held} expiresAt={expiresAt} />}
      <button className="start-over" disabled={busy} onClick={onStartOver}>↺ Start over</button>
      {confirming && <ReleaseDialog seats={held} busy={busy} onKeep={onKeep} onRelease={onRelease} />}
    </div>
  );
}

// Own component so the 250 ms tick re-renders only the timer.
function HoldTimer({ seats, expiresAt }: { seats: SeatID[]; expiresAt: string }) {
  const left = useCountdown(expiresAt) ?? 0;
  return (
    <div className={left < URGENT_SECONDS ? "hold-timer urgent" : "hold-timer"} role="timer"
      title={`${seats.join(", ")} reserved for you. Changing seats restarts the hold.`}>
      <span>Seats held for</span> <strong>{clock(left)}</strong>
    </div>
  );
}

function ReleaseDialog({ seats, busy, onKeep, onRelease }: { seats: SeatID[]; busy: boolean; onKeep: () => void; onRelease: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog ref={ref} className="confirm" aria-labelledby="confirm-title" onCancel={(e) => { e.preventDefault(); onKeep(); }}>
      <h3 id="confirm-title">Start over?</h3>
      {seats.length > 0
        ? <p>Your held {seats.length === 1 ? "seat" : "seats"} <b>{seats.join(", ")}</b> will be released now and other travellers can book them.</p>
        : <p>Your order will be cancelled and any seats it holds released now.</p>}
      <div className="confirm-actions">
        <button className="ghost" autoFocus disabled={busy} onClick={onKeep}>Keep my seats</button>
        <button className="danger" disabled={busy} onClick={onRelease}>{busy ? "Releasing…" : "Release and start over"}</button>
      </div>
    </dialog>
  );
}
