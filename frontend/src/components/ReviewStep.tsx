import { money, plural } from "../format";
import type { Flight, OrderState } from "../types";
import { FlightCard } from "./FlightCard";
import { Card, StepFooter } from "./ui";

interface Props {
  flight: Flight;
  order: OrderState;
  onBack: () => void;
  onNext: () => void;
}

export function ReviewStep({ flight, order, onBack, onNext }: Props) {
  const passengers = order.seats.length;
  return (
    <Card title="Review your trip" subtitle="Check everything before you pay.">
      <FlightCard flight={flight} />
      <dl className="facts">
        <dt>Passengers</dt><dd>{plural(passengers, "adult")}</dd>
        <dt>Seats</dt><dd>{order.seats.join(", ")}</dd>
      </dl>
      <table className="breakdown">
        <tbody>
          <tr><td>Fare × {passengers}</td><td>{money(order.fare)} each</td></tr>
        </tbody>
        <tfoot>
          <tr><td>Total</td><td>{money(order.total)}</td></tr>
        </tfoot>
      </table>
      <StepFooter onBack={onBack} busy={false} onNext={onNext} nextLabel="Continue to payment" />
    </Card>
  );
}
