import { clock, money, plural } from "../format";
import type { BaggageOption, Flight, OrderState } from "../types";
import { useCountdown } from "../useCountdown";
import { FlightCard } from "./FlightCard";

interface Props {
  flight: Flight;
  passengers: number;
  order: OrderState | null;
  baggage?: BaggageOption;
  onStartOver?: () => void;
}

const URGENT_SECONDS = 60;

// Sticky trip summary: itinerary, picks so far, live price and the hold countdown.
export function OrderPanel({ flight, passengers, order, baggage, onStartOver }: Props) {
  const secondsLeft = useCountdown(order?.expiresAt);
  const held = order?.seats.length ? order.seats : null;
  return (
    <aside className="summary">
      {order?.status === "PAYING" && <div className="hold paused">⏸ Hold paused while paying</div>}
      {held && secondsLeft !== null && (
        <div className={secondsLeft < URGENT_SECONDS ? "hold urgent" : "hold"} title="Changing seats restarts the hold">
          <span>Seats held for</span>
          <strong>{clock(secondsLeft)}</strong>
        </div>
      )}
      <h3>Your trip</h3>
      <FlightCard flight={flight} />
      <dl className="facts">
        <dt>Passengers</dt><dd>{passengers}</dd>
        <dt>Seats</dt><dd>{held?.join(", ") ?? "Not chosen yet"}</dd>
        <dt>Baggage</dt><dd>{baggage?.label ?? "Personal item"}</dd>
      </dl>
      <div className="total">
        <span>Total</span>
        <strong>{money(order?.total || flight.price * passengers)}</strong>
      </div>
      {!order?.total && <p className="muted small">{plural(passengers, "fare")} · baggage extra</p>}
      {onStartOver && <button className="link" onClick={onStartOver}>Start over</button>}
    </aside>
  );
}
