import { money } from "../format";
import type { Flight, OrderState } from "../types";
import { FlightCard } from "./FlightCard";

interface Props {
  order: OrderState;
  flight: Flight;
  onRestart: () => void;
}

const TITLES: Partial<Record<OrderState["status"], string>> = {
  CONFIRMED: "You're booked!",
  EXPIRED: "Your hold expired",
  CANCELLED: "Booking cancelled",
};

// Final screen: confirmation, payment failure or expired hold.
export function Outcome({ order, flight, onRestart }: Props) {
  const confirmed = order.status === "CONFIRMED";
  return (
    <section className={`card outcome ${confirmed ? "ok" : "bad"}`}>
      <div className="outcome-icon">{confirmed ? "✓" : "!"}</div>
      <h2>{TITLES[order.status] ?? "Payment failed"}</h2>
      {confirmed ? (
        <p>Confirmation <strong className="code">{order.confirmationCode}</strong> · {money(order.total)} paid · seats {order.seats.join(", ")}</p>
      ) : (
        <p className="muted">{order.failureReason}</p>
      )}
      <FlightCard flight={flight} />
      <button className="primary" onClick={onRestart}>{confirmed ? "Book another trip" : "Search again"}</button>
    </section>
  );
}
