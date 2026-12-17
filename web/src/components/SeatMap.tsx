import { memo, useEffect, useMemo, useRef } from "react";
import type { Flight, FlightState, SeatID, SeatStatus } from "../types";

interface Props {
  flight: Flight;
  seats: FlightState | null;
  orderId: string | null;
  selected: SeatID[];
  editable: boolean;
  onToggle: (seat: SeatID) => void;
}

const AISLE_AFTER = "C";
const LEGEND = {
  available: { label: "Available", hint: "Free — tap to pick" },
  selected: { label: "Your pick", hint: "Not held until you continue" },
  mine: { label: "Held by you", hint: "Reserved for you for 15 min" },
  held: { label: "On hold", hint: "Reserved by another traveller, may free up" },
  booked: { label: "Booked", hint: "Paid by another traveller" },
};

type SeatClass = keyof typeof LEGEND;

const TAKEN: SeatClass[] = ["held", "booked"];

// SeatIcon marks taken seats so they read without relying on colour: a clock for held, a cross for booked.
function SeatIcon({ cls, col }: { cls: SeatClass; col: string }) {
  if (cls === "selected" || cls === "mine") return <>{col}</>;
  if (cls === "held") {
    return <svg viewBox="0 0 16 16" aria-hidden><circle cx="8" cy="8" r="5.5" /><path d="M8 5v3.2l2 1.3" /></svg>;
  }
  if (cls === "booked") return <svg viewBox="0 0 16 16" aria-hidden><path d="M5 5l6 6M11 5l-6 6" /></svg>;
  return null;
}

// isPickable: free, or already held by this order.
export function isPickable(seats: FlightState | null, id: SeatID, orderId: string | null): boolean {
  const state = seats?.seats[id];
  return !state || state.status === "AVAILABLE" || (state.status === "HELD" && state.orderId === orderId);
}

// seatPosition names a seat by its column: window at the edges, aisle next to the aisle.
export function seatPosition(flight: Flight, id: SeatID): "Window" | "Aisle" | "Middle" {
  const col = id.replace(/^\d+/, "");
  const i = flight.columns.indexOf(col);
  if (i === 0 || i === flight.columns.length - 1) return "Window";
  if (col === AISLE_AFTER || flight.columns[i - 1] === AISLE_AFTER) return "Aisle";
  return "Middle";
}

function seatClass(seats: FlightState | null, id: SeatID, orderId: string | null, selected: SeatID[]): SeatClass {
  const state = seats?.seats[id];
  if (!isPickable(seats, id, orderId)) return state?.status === "BOOKED" ? "booked" : "held";
  if (selected.includes(id)) return "selected";
  return state?.status === "HELD" ? "mine" : "available";
}

// useChangedSeats returns the seats whose state moved since the previous live snapshot.
function useChangedSeats(seats: FlightState | null) {
  const previous = useRef<FlightState | null>(null);
  const changed = useMemo(() => {
    const before = previous.current;
    if (!before || !seats) return new Set<SeatID>();
    return new Set(Object.keys(seats.seats).filter((id) =>
      before.seats[id]?.status !== seats.seats[id].status || before.seats[id]?.orderId !== seats.seats[id].orderId));
  }, [seats]);
  useEffect(() => { previous.current = seats; }, [seats]);
  return changed;
}

// The over-wing exit row sits a little behind mid-cabin.
const exitRow = (rows: number) => Math.round(rows * 0.4);

interface SeatProps {
  id: SeatID;
  cls: SeatClass;
  col: string;
  label: string;
  flash: boolean;
  loading: boolean;
  disabled: boolean;
  onToggle: (seat: SeatID) => void;
}

// Memoized so a live update re-renders only the seats whose state changed.
const Seat = memo(function Seat({ id, cls, col, label, flash, loading, disabled, onToggle }: SeatProps) {
  // Until the live map arrives a seat's state is unknown, so it can't be picked.
  return (
    <button title={label} aria-label={label} className={`seat ${loading ? "loading" : cls}${flash ? " flash" : ""}`}
      disabled={disabled} onClick={() => onToggle(id)}>
      <SeatIcon cls={cls} col={col} />
    </button>
  );
});

export function SeatMap({ flight, seats, orderId, selected, editable, onToggle }: Props) {
  const rows = useMemo(() => Array.from({ length: flight.rows }, (_, i) => i + 1), [flight.rows]);
  const changed = useChangedSeats(seats);
  const exit = exitRow(flight.rows);
  const counts = useMemo(() => {
    const by: Record<SeatStatus, number> = { AVAILABLE: 0, HELD: 0, BOOKED: 0 };
    for (const s of Object.values(seats?.seats ?? {})) by[s.status]++;
    return { available: by.AVAILABLE, held: by.HELD, booked: by.BOOKED } as Partial<Record<SeatClass, number>>;
  }, [seats]);
  const total = rows.length * flight.columns.length;
  const aisleAt = flight.columns.indexOf(AISLE_AFTER) + 1;
  const left = flight.columns.slice(0, aisleAt);
  const right = flight.columns.slice(aisleAt);

  const seat = (row: number, col: string) => {
    const id = `${row}${col}`;
    const cls = seatClass(seats, id, orderId, selected);
    const flash = changed.has(id);
    // The version key restarts the flash animation on just the changed seat.
    return (
      <Seat key={flash ? `${id}@${seats?.version}` : id} id={id} cls={cls} col={col} flash={flash}
        label={seats ? `${id} · ${seatPosition(flight, id)} · ${LEGEND[cls].label}: ${LEGEND[cls].hint}` : `${id} · loading`}
        loading={!seats} disabled={!editable || !seats || TAKEN.includes(cls)} onToggle={onToggle} />
    );
  };

  return (
    <div className="seatmap">
      <aside className="legend">
        <span className={seats ? "live on" : "live"}>
          {seats ? `Live · ${counts.available} of ${total} seats free` : "Connecting…"}
        </span>
        {([["You can pick", ["available", "selected", "mine"]], ["Taken", TAKEN]] as const).map(([group, classes]) => (
          <div key={group} className="legend-group">
            <h4>{group}</h4>
            {classes.map((cls) => (
              <div key={cls} className="legend-item">
                <i className={`seat ${cls}`}><SeatIcon cls={cls} col="A" /></i>
                <div>
                  <strong>{LEGEND[cls].label}{seats && counts[cls] != null && <em>{counts[cls]}</em>}</strong>
                  <span>{LEGEND[cls].hint}</span>
                </div>
              </div>
            ))}
          </div>
        ))}
      </aside>
      <div className="plane" aria-label={`Seat map, ${flight.number}`}>
        <div className="cabin-row cols" aria-hidden>
          <div className="block">{left.map((c) => <span key={c} className="col">{c}</span>)}</div>
          <span className="aisle" />
          <div className="block">{right.map((c) => <span key={c} className="col">{c}</span>)}</div>
        </div>
        {rows.map((row) => (
          <div key={row} className={row === exit ? "cabin-row exit" : "cabin-row"}>
            <div className="block">{left.map((col) => seat(row, col))}</div>
            <span className="aisle">{row}</span>
            <div className="block">{right.map((col) => seat(row, col))}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
