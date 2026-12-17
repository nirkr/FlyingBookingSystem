import { memo, useCallback, useMemo, useState } from "react";
import { api } from "../api";
import { day, daysBetween, flightMinutes, money, plural, utcHour } from "../format";
import type { Airport, Flight, SearchQuery } from "../types";
import { useAsync } from "../useAsync";
import { FlightCard } from "./FlightCard";

interface Props {
  query: SearchQuery;
  airports: Airport[];
  onSelect: (flight: Flight) => void;
}

// Departure windows in UTC, matching the times shown on every card.
const PARTS = [
  { id: "morning", label: "Morning", range: "00–12", has: (h: number) => h < 12 },
  { id: "afternoon", label: "Afternoon", range: "12–18", has: (h: number) => h >= 12 && h < 18 },
  { id: "evening", label: "Evening", range: "18–24", has: (h: number) => h >= 18 },
] as const;

type PartId = (typeof PARTS)[number]["id"];

const SORTS = {
  price: { label: "Price", by: (f: Flight) => f.price },
  departure: { label: "Departure time", by: (f: Flight) => Date.parse(f.departsAt) },
  duration: { label: "Duration", by: flightMinutes },
};

type SortKey = keyof typeof SORTS;

const NO_FLIGHTS: Flight[] = [];
const dayOf = (f: Flight) => f.departsAt.slice(0, 10);
const partOf = (f: Flight) => PARTS.find((p) => p.has(utcHour(f.departsAt)))!.id;

export function FlightList({ query, airports, onSelect }: Props) {
  // Results carry the query they answer, so the header and date strip never mix old flights with new dates.
  const results = useAsync(() => api.search(query).then((flights) => ({ query, flights })), JSON.stringify(query));
  const shown = results.data?.query ?? query;
  const flights = results.data?.flights ?? NO_FLIGHTS;
  const refreshing = results.loading && results.data !== null;

  const [pickedDay, setDay] = useState<string | null>(null);
  const [parts, setParts] = useState<PartId[]>([]);
  const [sort, setSort] = useState<SortKey>("price");
  // A day outside the newly searched range falls back to all dates.
  const activeDay = pickedDay && pickedDay >= shown.dateFrom && pickedDay <= shown.dateTo ? pickedDay : null;

  const city = useCallback((code: string) => airports.find((a) => a.code === code)?.city ?? code, [airports]);

  const lowestByDay = useMemo(() => {
    const low = new Map<string, number>();
    for (const f of flights) low.set(dayOf(f), Math.min(f.price, low.get(dayOf(f)) ?? Infinity));
    return low;
  }, [flights]);
  const days = useMemo(() => daysBetween(shown.dateFrom, shown.dateTo), [shown.dateFrom, shown.dateTo]);
  const lowest = useMemo(() => Math.min(...lowestByDay.values()), [lowestByDay]);

  const onDay = useMemo(() => (activeDay ? flights.filter((f) => dayOf(f) === activeDay) : flights), [flights, activeDay]);
  const partCounts = useMemo(() => {
    const counts: Record<PartId, number> = { morning: 0, afternoon: 0, evening: 0 };
    for (const f of onDay) counts[partOf(f)]++;
    return counts;
  }, [onDay]);
  const visible = useMemo(() => {
    const kept = parts.length ? onDay.filter((f) => parts.includes(partOf(f))) : onDay;
    return [...kept].sort((a, b) => SORTS[sort].by(a) - SORTS[sort].by(b));
  }, [onDay, parts, sort]);

  const togglePart = useCallback((id: PartId) => setParts((cur) => (cur.includes(id) ? cur.filter((p) => p !== id) : [...cur, id])), []);
  const reset = useCallback(() => { setDay(null); setParts([]); }, []);
  const filtered = activeDay !== null || parts.length > 0;

  return (
    <div className="results" aria-busy={results.loading}>
      <div className="results-head">
        <h2>{city(shown.from)} → {city(shown.to)}</h2>
        <span className="muted">{day(shown.dateFrom)} – {day(shown.dateTo)} · {plural(shown.passengers, "passenger")}</span>
      </div>

      <div className={refreshing ? "filters refreshing" : "filters"}>
        <div className="progress" aria-hidden />
        <div className="date-strip" role="group" aria-label="Departure date">
          <button className="date-chip" aria-pressed={activeDay === null} onClick={() => setDay(null)}>
            <span>All dates</span>
            <b>{flights.length ? `from ${money(lowest)}` : "—"}</b>
          </button>
          {days.map((d) => {
            const low = lowestByDay.get(d);
            return (
              <button key={d} className={low === lowest ? "date-chip best" : "date-chip"} aria-pressed={activeDay === d}
                disabled={low === undefined} onClick={() => setDay(d)}>
                <span>{day(d)}</span>
                <b>{low === undefined ? "No flights" : money(low)}</b>
              </button>
            );
          })}
        </div>
        <div className="filter-row">
          <div className="chips" role="group" aria-label="Departure time">
            <span className="filter-label">Departure</span>
            {PARTS.map((p) => (
              <button key={p.id} className="chip" aria-pressed={parts.includes(p.id)}
                disabled={partCounts[p.id] === 0 && !parts.includes(p.id)} onClick={() => togglePart(p.id)}>
                {p.label} <span className="muted">{p.range}</span> <em>{partCounts[p.id]}</em>
              </button>
            ))}
          </div>
          <label className="sort">
            <span>Sort by</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
              {(Object.keys(SORTS) as SortKey[]).map((k) => <option key={k} value={k}>{SORTS[k].label}</option>)}
            </select>
          </label>
        </div>
      </div>

      <div className="results-meta">
        <span>
          {results.data ? <><b>{visible.length}</b> of {plural(flights.length, "flight")}</> : "Searching flights…"}
          <span className="muted"> · times in UTC · price per passenger</span>
        </span>
        {filtered && <button className="link" onClick={reset}>Reset filters</button>}
      </div>

      {results.error && <div className="error">{results.error}</div>}
      <ul className={refreshing ? "flight-list refreshing" : "flight-list"}>
        {!results.data && !results.error && [0, 1, 2].map((i) => <li key={i} className="skeleton" aria-hidden />)}
        {visible.map((f) => <FlightRow key={f.id} flight={f} disabled={refreshing} onSelect={onSelect} />)}
      </ul>
      {results.data?.flights.length === 0 && <p className="muted center">No flights on these dates. Try a wider date range.</p>}
      {flights.length > 0 && visible.length === 0 && (
        <p className="muted center">No flights match these filters. <button className="link" onClick={reset}>Reset filters</button></p>
      )}
    </div>
  );
}

const FlightRow = memo(function FlightRow({ flight, disabled, onSelect }: { flight: Flight; disabled: boolean; onSelect: (f: Flight) => void }) {
  return (
    <li>
      <FlightCard flight={flight}>
        <span className="price">{money(flight.price)}</span>
        <button className="primary" disabled={disabled} onClick={() => onSelect(flight)}>Select</button>
      </FlightCard>
    </li>
  );
});
