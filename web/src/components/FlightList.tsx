import type { Flight } from "../types";

interface Props {
  flights: Flight[];
  selectedId: string | null;
  locked: boolean;
  onSelect: (id: string) => void;
}

const departure = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function FlightList({ flights, selectedId, locked, onSelect }: Props) {
  return (
    <ul className="flights">
      {flights.map((f) => (
        <li key={f.id}>
          <button className={f.id === selectedId ? "flight active" : "flight"} disabled={locked} onClick={() => onSelect(f.id)}>
            <strong>{f.origin} → {f.destination}</strong>
            <span>{f.number} · {departure(f.departsAt)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
