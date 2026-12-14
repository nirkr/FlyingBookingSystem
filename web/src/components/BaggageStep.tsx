import { useState } from "react";
import { api } from "../api";
import { money } from "../format";
import type { BaggageID, BaggageOption, OrderState } from "../types";
import type { Run } from "../useAction";
import { Card, StepFooter } from "./ui";

interface Props {
  options: BaggageOption[];
  order: OrderState;
  busy: boolean;
  run: Run;
  onBack: () => void;
  onNext: () => void;
}

export function BaggageStep({ options, order, busy, run, onBack, onNext }: Props) {
  const [choice, setChoice] = useState<BaggageID>(order.baggage);
  const proceed = async () => {
    const ok = await run(async () => {
      if (choice !== order.baggage) await api.setBaggage(order.orderId, choice);
    });
    if (ok) onNext();
  };
  return (
    <Card title="Baggage" subtitle="One allowance for every passenger on this booking.">
      <div className="options">
        {options.map((o) => (
          <label key={o.id} className={o.id === choice ? "option active" : "option"}>
            <input type="radio" name="baggage" checked={o.id === choice} onChange={() => setChoice(o.id)} />
            <span className="option-body">
              <strong>{o.label}</strong>
              <span className="muted">{o.detail}</span>
            </span>
            <span className="price">{o.price ? `+${money(o.price)}` : "Included"}</span>
          </label>
        ))}
      </div>
      <StepFooter onBack={onBack} busy={busy} onNext={proceed} nextLabel="Continue to review" />
    </Card>
  );
}
