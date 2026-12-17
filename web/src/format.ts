import type { Flight } from "./types";

// Flight times are UTC in the catalog and are shown as UTC.
const utc = { timeZone: "UTC" } as const;

export const money = (usd: number) => `$${usd.toLocaleString("en-US")}`;

export const time = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { ...utc, hour: "2-digit", minute: "2-digit" });

export const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { ...utc, weekday: "short", day: "numeric", month: "short" });

export const minutesBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 60000);

export const flightMinutes = (f: Flight) => minutesBetween(f.departsAt, f.arrivesAt);

export const duration = (minutes: number) => `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;

export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

export const isoDate = (d: Date) => d.toISOString().slice(0, 10);

export const today = () => isoDate(new Date());

export const addDays = (iso: string, days: number) => isoDate(new Date(Date.parse(iso) + days * 86_400_000));

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export const utcHour = (iso: string) => new Date(iso).getUTCHours();

// Every ISO date from..to inclusive.
export const daysBetween = (from: string, to: string) => {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
};
