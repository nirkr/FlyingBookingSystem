import { money, plural } from "../format";
import type { BaggageOption, Flight, OrderState } from "../types";
import { FlightCard } from "./FlightCard";
import { Card, StepFooter } from "./ui";

interface Props {
  flight: Flight;
  order: OrderState;
  baggage?: BaggageOption;
  onBack: () => void;
  onNext: () => void;
}

export function ReviewStep({ flight, order, baggage, onBack, onNext }: Props) {
  const passengers = order.seats.length;
  const lines = [
    { label: `Fare × ${passengers}`, amount: order.fare * passengers },
    { label: `${baggage?.label ?? "Baggage"} × ${passengers}`, amount: (baggage?.price ?? 0) * passengers },
  ];
  return (
    <Card title="Review your trip" subtitle="Check everything before you pay.">
      <FlightCard flight={flight} />
      <dl className="facts">
        <dt>Passengers</dt><dd>{plural(passengers, "adult")}</dd>
        <dt>Seats</dt><dd>{order.seats.join(", ")}</dd>
        <dt>Baggage</dt><dd>{baggage?.label} · {baggage?.detail}</dd>
      </dl>
      <table className="breakdown">
        <tbody>
          {lines.map((l) => <tr key={l.label}><td>{l.label}</td><td>{money(l.amount)}</td></tr>)}
        </tbody>
        <tfoot>
          <tr><td>Total</td><td>{money(order.total)}</td></tr>
        </tfoot>
      </table>
      <StepFooter onBack={onBack} busy={false} onNext={onNext} nextLabel="Continue to payment" />
    </Card>
  );
}
