import { useEffect, useMemo, useRef } from "react";
import type { Flight, FlightState, SeatID } from "../types";

interface Props {
  flight: Flight;
  seats: FlightState | null;
  orderId: string | null;
  selected: SeatID[];
  editable: boolean;
  onToggle: (seat: SeatID) => void;
}

const AISLE_AFTER = "C";
const LEGEND = { available: "Available", selected: "Your pick", mine: "Held by you", held: "On hold", booked: "Booked" };

type SeatClass = keyof typeof LEGEND;

// isPickable: free, or already held by this order.
export function isPickable(seats: FlightState | null, id: SeatID, orderId: string | null) {
  const state = seats?.seats[id];
  return !state || state.status === "AVAILABLE" || (state.status === "HELD" && state.orderId === orderId);
}

// seatPosition names a seat by its column: window at the edges, aisle next to the aisle.
export function seatPosition(flight: Flight, id: SeatID) {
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
  const free = seats ? Object.values(seats.seats).filter((s) => s.status === "AVAILABLE").length : null;

  return (
    <div className="seatmap">
      <div className="seatmap-top">
        <span className={seats ? "live on" : "live"}>
          {free === null ? "Connecting…" : `Live · ${free} of ${rows.length * flight.columns.length} seats free`}
        </span>
        <div className="legend">
          {Object.entries(LEGEND).map(([cls, label]) => (
            <span key={cls}><i className={`seat ${cls}`} />{label}</span>
          ))}
        </div>
      </div>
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
              const label = `${id} · ${seatPosition(flight, id)} · ${LEGEND[cls]}`;
              return (
                <button key={changed.has(id) ? `${id}@${seats?.version}` : id} title={label} aria-label={label}
                  className={`seat ${cls}${col === AISLE_AFTER ? " aisle" : ""}${changed.has(id) ? " flash" : ""}`}
                  disabled={!editable || cls === "held" || cls === "booked"} onClick={() => onToggle(id)}>
                  {cls === "selected" || cls === "mine" ? col : ""}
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
