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
const LEGEND = { available: "Available", selected: "Your pick", mine: "Held by you", taken: "Taken" };

type SeatClass = keyof typeof LEGEND;

// isPickable: free, or already held by this order.
export function isPickable(seats: FlightState | null, id: SeatID, orderId: string | null) {
  const state = seats?.seats[id];
  return !state || state.status === "AVAILABLE" || (state.status === "HELD" && state.orderId === orderId);
}

function seatClass(seats: FlightState | null, id: SeatID, orderId: string | null, selected: SeatID[]): SeatClass {
  if (!isPickable(seats, id, orderId)) return "taken";
  if (selected.includes(id)) return "selected";
  return seats?.seats[id]?.status === "HELD" ? "mine" : "available";
}

export function SeatMap({ flight, seats, orderId, selected, editable, onToggle }: Props) {
  const rows = Array.from({ length: flight.rows }, (_, i) => i + 1);
  return (
    <div className="seatmap">
      <div className="legend">
        {Object.entries(LEGEND).map(([cls, label]) => (
          <span key={cls}><i className={`seat ${cls}`} />{label}</span>
        ))}
      </div>
      <div className="fuselage">
        <div className="cols">
          <span className="rownum" />
          {flight.columns.map((c) => <span key={c} className={c === AISLE_AFTER ? "col aisle" : "col"}>{c}</span>)}
        </div>
        {rows.map((row) => (
          <div className="row" key={row}>
            <span className="rownum">{row}</span>
            {flight.columns.map((col) => {
              const id = `${row}${col}`;
              const cls = seatClass(seats, id, orderId, selected);
              return (
                <button key={id} className={`seat ${cls} ${col === AISLE_AFTER ? "aisle" : ""}`} title={id}
                  aria-label={`Seat ${id}, ${LEGEND[cls]}`} disabled={!editable || cls === "taken"} onClick={() => onToggle(id)}>
                  {cls === "selected" ? "✓" : ""}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
