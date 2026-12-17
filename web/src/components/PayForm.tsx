import { useState } from "react";
import { api } from "../api";
import { money } from "../format";
import type { OrderState } from "../types";
import type { Run } from "../useAction";
import { Card, Field, StepFooter } from "./ui";

interface Props {
  order: OrderState;
  busy: boolean;
  run: Run;
  onReply: (state: OrderState) => void;
  onBack: () => void;
}

const CODE = /^\d{5}$/;

export function PayForm({ order, busy, run, onReply, onBack }: Props) {
  const [code, setCode] = useState("");
  if (order.status === "PAYING") {
    return (
      <Card title="Processing payment" subtitle="Your seats stay held while we talk to the bank.">
        <div className="paying"><span className="spinner" />Authorizing {money(order.total)}… up to 3 attempts within 10 seconds.</div>
      </Card>
    );
  }
  const pay = () => run(async () => onReply(await api.pay(order.orderId, code)));
  return (
    <Card title="Payment" subtitle="Any 5 digits; the code stands in for your card.">
      <form className="pay" onSubmit={(e) => { e.preventDefault(); if (CODE.test(code)) pay(); }}>
        <Field label="Payment code">
          <input inputMode="numeric" autoComplete="one-time-code" maxLength={5} placeholder="•••••" value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} autoFocus />
        </Field>
        <p className="muted small">Simulated bank: ~15% of attempts decline, retried up to 3 times within 10 s.</p>
      </form>
      <StepFooter onBack={onBack} busy={busy} onNext={pay} nextDisabled={!CODE.test(code)} nextLabel={`Pay ${money(order.total)}`} />
    </Card>
  );
}
