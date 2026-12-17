import { memo } from "react";
import { money, plural } from "../format";
import type { Flight, OrderState } from "../types";
import { FlightCard } from "./FlightCard";

interface Props {
  flight: Flight;
  passengers: number;
  order: OrderState | null;
}

// Sticky trip summary: itinerary, picks so far and the live price.
export const OrderPanel = memo(function OrderPanel({ flight, passengers, order }: Props) {
  const held = order?.seats.length ? order.seats : null;
  return (
    <aside className="summary">
      {order?.status === "PAYING" && <div className="hold paused">⏸ Hold paused while paying</div>}
      <h3>Your trip</h3>
      <FlightCard flight={flight} />
      <dl className="facts">
        <dt>Passengers</dt><dd>{passengers}</dd>
        <dt>Seats</dt><dd>{held?.join(", ") ?? "Not chosen yet"}</dd>
      </dl>
      <div className="total">
        <span>Total</span>
        <strong>{money(order?.total || flight.price * passengers)}</strong>
      </div>
      {!order?.total && <p className="muted small">{plural(passengers, "fare")} · {money(flight.price)} each</p>}
    </aside>
  );
});
