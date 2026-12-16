import { useEffect, useMemo, useRef } from "react";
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

// Cabin landmarks are drawn from the row count: doors at both ends, over-wing exits mid-cabin.
function landmarks(rows: number) {
  const wingFrom = Math.round(rows * 0.4);
  const wingTo = Math.round(rows * 0.65);
  return { wing: (row: number) => row >= wingFrom && row <= wingTo, exit: (row: number) => row === wingFrom };
}

export function SeatMap({ flight, seats, orderId, selected, editable, onToggle }: Props) {
  const rows = Array.from({ length: flight.rows }, (_, i) => i + 1);
  const changed = useChangedSeats(seats);
  const { wing, exit } = landmarks(flight.rows);
  const count = (status: SeatStatus) => seats ? Object.values(seats.seats).filter((s) => s.status === status).length : null;
  const counts: Partial<Record<SeatClass, number | null>> = { available: count("AVAILABLE"), held: count("HELD"), booked: count("BOOKED") };

  return (
    <div className="seatmap">
      <aside className="legend">
        <span className={seats ? "live on" : "live"}>
          {seats ? `Live · ${counts.available} of ${rows.length * flight.columns.length} seats free` : "Connecting…"}
        </span>
        {([["You can pick", ["available", "selected", "mine"]], ["Taken", TAKEN]] as const).map(([group, classes]) => (
          <div key={group} className="legend-group">
            <h4>{group}</h4>
            {classes.map((cls) => (
              <div key={cls} className="legend-item">
                <i className={`seat ${cls}`}><SeatIcon cls={cls} col="A" /></i>
                <div>
                  <strong>{LEGEND[cls].label}{counts[cls] != null && <em>{counts[cls]}</em>}</strong>
                  <span>{LEGEND[cls].hint}</span>
                </div>
              </div>
            ))}
          </div>
        ))}
      </aside>
      <div className="plane">
        <div className="nose">Front</div>
        <div className="facilities"><span>Galley</span><span>WC</span></div>
        <div className="cols">
          <span className="rownum" />
          {flight.columns.map((c) => <span key={c} className={c === AISLE_AFTER ? "col aisle" : "col"}>{c}</span>)}
          <span className="rownum" />
        </div>
        {rows.map((row) => (
          <div key={row} className={`row${wing(row) ? " wing" : ""}${exit(row) ? " exit" : ""}`}>
            <span className="rownum">{row}</span>
            {flight.columns.map((col) => {
              const id = `${row}${col}`;
              const cls = seatClass(seats, id, orderId, selected);
              const flash = changed.has(id);
              const label = `${id} · ${seatPosition(flight, id)} · ${LEGEND[cls].label}: ${LEGEND[cls].hint}`;
              return (
                <button key={flash ? `${id}@${seats?.version}` : id} title={label} aria-label={label}
                  className={`seat ${cls}${col === AISLE_AFTER ? " aisle" : ""}${flash ? " flash" : ""}`}
                  disabled={!editable || TAKEN.includes(cls)} onClick={() => onToggle(id)}>
                  <SeatIcon cls={cls} col={col} />
                </button>
              );
            })}
            <span className="rownum">{row}</span>
          </div>
        ))}
        <div className="facilities"><span>WC</span><span>Galley</span></div>
      </div>
    </div>
  );
}
