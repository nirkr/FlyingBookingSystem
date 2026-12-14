import { useState } from "react";
import { api } from "../api";
import { day, duration, minutesBetween, money, plural } from "../format";
import type { Airport, Flight, SearchQuery } from "../types";
import { useAsync } from "../useAsync";
import { FlightCard } from "./FlightCard";

interface Props {
  query: SearchQuery;
  airports: Airport[];
  onEdit: () => void;
  onSelect: (flight: Flight) => void;
}

const flightMinutes = (f: Flight) => minutesBetween(f.departsAt, f.arrivesAt);

const SORTS = {
  cheapest: { label: "Cheapest", by: (f: Flight) => f.price, show: (f: Flight) => money(f.price) },
  fastest: { label: "Fastest", by: flightMinutes, show: (f: Flight) => duration(flightMinutes(f)) },
  earliest: { label: "Earliest", by: (f: Flight) => Date.parse(f.departsAt), show: (f: Flight) => day(f.departsAt) },
};

type SortKey = keyof typeof SORTS;

const sortedBy = (flights: Flight[], key: SortKey) => [...flights].sort((a, b) => SORTS[key].by(a) - SORTS[key].by(b));

export function FlightList({ query, airports, onEdit, onSelect }: Props) {
  const results = useAsync(() => api.search(query), JSON.stringify(query));
  const [sort, setSort] = useState<SortKey>("cheapest");
  const city = (code: string) => airports.find((a) => a.code === code)?.city ?? code;
  const sorted = sortedBy(results.data ?? [], sort);

  return (
    <div className="results">
      <div className="search-summary">
        <div>
          <strong>{city(query.from)} → {city(query.to)}</strong>
          <span className="muted"> · {day(query.dateFrom)} – {day(query.dateTo)} · {plural(query.passengers, "passenger")}</span>
        </div>
        <button className="ghost" onClick={onEdit}>Edit search</button>
      </div>

      {results.loading && <p className="muted center">Searching flights…</p>}
      {results.error && <div className="error">{results.error}</div>}
      {results.data?.length === 0 && <p className="muted center">No flights on these dates. Try a wider date range.</p>}

      {sorted.length > 0 && (
        <>
          <div className="sort-tabs" role="tablist">
            {(Object.keys(SORTS) as SortKey[]).map((key) => {
              const best = sortedBy(sorted, key)[0];
              return (
                <button key={key} role="tab" className={key === sort ? "active" : ""} onClick={() => setSort(key)}>
                  <strong>{SORTS[key].label}</strong>
                  <span>{SORTS[key].show(best)}</span>
                </button>
              );
            })}
          </div>
          <p className="muted small">{plural(sorted.length, "flight")} · times in UTC · price per passenger</p>
          <ul className="flight-list">
            {sorted.map((f) => (
              <li key={f.id}>
                <FlightCard flight={f}>
                  <span className="price">{money(f.price)}</span>
                  <button className="primary" onClick={() => onSelect(f)}>Select</button>
                </FlightCard>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
