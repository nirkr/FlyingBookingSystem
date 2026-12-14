import type { ReactNode } from "react";
import { day, duration, minutesBetween, time } from "../format";
import type { Flight } from "../types";

// One flight's itinerary; children render on the right (price, select button).
export function FlightCard({ flight, children }: { flight: Flight; children?: ReactNode }) {
  const nextDay = day(flight.arrivesAt) !== day(flight.departsAt);
  return (
    <article className="flight-card">
      <div className="itinerary">
        <div className="meta">{day(flight.departsAt)} · {flight.number}</div>
        <div className="leg">
          <div className="end">
            <strong>{time(flight.departsAt)}</strong>
            <span>{flight.origin}</span>
          </div>
          <div className="path">
            <span>{duration(minutesBetween(flight.departsAt, flight.arrivesAt))}</span>
            <i />
            <span>Direct</span>
          </div>
          <div className="end">
            <strong>{time(flight.arrivesAt)}{nextDay && <sup>+1</sup>}</strong>
            <span>{flight.destination}</span>
          </div>
        </div>
      </div>
      {children && <div className="flight-aside">{children}</div>}
    </article>
  );
}
