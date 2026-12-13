import type { OrderState, SeatID } from "../types";
import { useCountdown } from "../useCountdown";
import { PayForm } from "./PayForm";

interface Props {
  order: OrderState | null;
  selected: SeatID[];
  busy: boolean;
  onHold: () => void;
  onPay: (code: string) => void;
  onRestart: () => void;
}

const sameSeats = (a: SeatID[], b: SeatID[]) => a.length === b.length && a.every((s) => b.includes(s));

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export function OrderPanel({ order, selected, busy, onHold, onPay, onRestart }: Props) {
  const secondsLeft = useCountdown(order?.expiresAt);
  if (!order) return <div className="panel muted">Connecting to your order…</div>;

  const editable = order.status === "CREATED" || order.status === "SEATS_HELD";
  const changed = selected.length > 0 && !sameSeats(selected, order.seats);
  return (
    <div className="panel">
      <div className="panel-head">
        <span className={`badge ${order.status}`}>{order.status.replace("_", " ")}</span>
        {editable && secondsLeft !== null && (
          <span className={secondsLeft < 60 ? "timer urgent" : "timer"} title="Seat hold; any seat change restarts it">
            ⏱ {clock(secondsLeft)}
          </span>
        )}
      </div>

      <p>Held seats: <strong>{order.seats.length ? order.seats.join(", ") : "none yet"}</strong></p>

      {editable && (changed || !order.seats.length) && (
        <button disabled={!changed || busy} onClick={onHold}>
          {order.seats.length ? `Update to ${selected.length} seat(s)` : `Hold ${selected.length} seat(s)`}
        </button>
      )}
      {order.status === "SEATS_HELD" && !changed && <PayForm busy={busy} onPay={onPay} />}
      {order.status === "PAYING" && <p className="info">Validating your payment code… the seat timer is paused.</p>}
      {order.status === "CONFIRMED" && (
        <p className="success">Booked! Confirmation <strong>{order.confirmationCode}</strong> for seats {order.seats.join(", ")}.</p>
      )}
      {(order.status === "PAYMENT_FAILED" || order.status === "EXPIRED") && <p className="failure">{order.failureReason}</p>}
      {(order.status === "CONFIRMED" || order.status === "PAYMENT_FAILED" || order.status === "EXPIRED") && (
        <button onClick={onRestart}>Start a new order</button>
      )}
    </div>
  );
}
