import { memo, useState } from "react";
import { addDays, today } from "../format";
import type { Airport, SearchQuery } from "../types";
import { Field } from "./ui";

interface Props {
  airports: Airport[];
  initial: SearchQuery;
  onSearch: (q: SearchQuery) => void;
}

const SCHEDULE_DAYS = 60;
const MAX_PASSENGERS = 6;

// Memoized: re-renders only when airports or the submitted query change, not on result updates.
export const SearchForm = memo(function SearchForm({ airports, initial, onSearch }: Props) {
  const [q, setQ] = useState(initial);
  const set = (patch: Partial<SearchQuery>) => setQ((cur) => ({ ...cur, ...patch }));
  const minDate = today();
  const valid = q.from !== q.to && q.dateFrom <= q.dateTo;
  const stale = JSON.stringify(q) !== JSON.stringify(initial);

  const airportSelect = (value: string, onChange: (code: string) => void) => (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {airports.map((a) => <option key={a.code} value={a.code}>{a.city} ({a.code})</option>)}
    </select>
  );

  return (
    <form className="search" onSubmit={(e) => { e.preventDefault(); if (valid) onSearch(q); }}>
      <div className="search-route">
        <Field label="From">{airportSelect(q.from, (from) => set({ from }))}</Field>
        <button type="button" className="swap" title="Swap" onClick={() => set({ from: q.to, to: q.from })}>⇄</button>
        <Field label="To">{airportSelect(q.to, (to) => set({ to }))}</Field>
      </div>
      <Field label="Earliest departure">
        <input type="date" value={q.dateFrom} min={minDate} max={addDays(minDate, SCHEDULE_DAYS - 1)}
          onChange={(e) => set({ dateFrom: e.target.value, dateTo: e.target.value > q.dateTo ? e.target.value : q.dateTo })} />
      </Field>
      <Field label="Latest departure">
        <input type="date" value={q.dateTo} min={q.dateFrom} max={addDays(minDate, SCHEDULE_DAYS - 1)}
          onChange={(e) => set({ dateTo: e.target.value })} />
      </Field>
      <Field label="Passengers">
        <select value={q.passengers} onChange={(e) => set({ passengers: Number(e.target.value) })}>
          {Array.from({ length: MAX_PASSENGERS }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </Field>
      <button type="submit" className="primary search-go" disabled={!valid}>Search flights</button>
      {q.from === q.to && <p className="form-hint">Pick two different airports.</p>}
      {valid && stale && <p className="form-hint stale">Search to update the flights below.</p>}
    </form>
  );
});
