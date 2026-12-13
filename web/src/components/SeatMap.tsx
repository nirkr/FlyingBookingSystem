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

function seatClass(seats: FlightState | null, id: SeatID, orderId: string | null, selected: SeatID[]) {
  const state = seats?.seats[id];
  const mine = state?.status === "HELD" && state.orderId === orderId;
  if (selected.includes(id)) return "selected";
  if (mine) return "mine";
  if (state?.status === "BOOKED") return "booked";
  if (state?.status === "HELD") return "held";
  return "available";
}

export function SeatMap({ flight, seats, orderId, selected, editable, onToggle }: Props) {
  const rows = Array.from({ length: flight.rows }, (_, i) => i + 1);
  return (
    <div className="seatmap">
      <div className="legend">
        {["available", "selected", "mine", "held", "booked"].map((c) => (
          <span key={c}><i className={`seat ${c}`} />{c === "mine" ? "yours (unselected)" : c}</span>
        ))}
      </div>
      {rows.map((row) => (
        <div className="row" key={row}>
          <span className="rownum">{row}</span>
          {flight.columns.map((col) => {
            const id = `${row}${col}`;
            const cls = seatClass(seats, id, orderId, selected);
            const clickable = editable && (cls === "available" || cls === "selected" || cls === "mine");
            return (
              <button key={id} className={`seat ${cls} ${col === AISLE_AFTER ? "aisle" : ""}`} title={id}
                disabled={!clickable} onClick={() => onToggle(id)}>
                {col}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
