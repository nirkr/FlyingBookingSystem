import { useState } from "react";
import { api } from "../api";
import { plural } from "../format";
import type { Flight, FlightState, OrderState, SeatID } from "../types";
import type { Run } from "../useAction";
import { useEventStream } from "../useEventStream";
import { isPickable, SeatMap } from "./SeatMap";
import { Card, StepFooter } from "./ui";

interface Props {
  flight: Flight;
  passengers: number;
  order: OrderState | null;
  orderId: string | null;
  busy: boolean;
  run: Run;
  onOrder: (orderId: string) => void;
  onBack?: () => void;
  onNext: () => void;
}

const sameSeats = (a: SeatID[], b: SeatID[]) => a.length === b.length && a.every((s) => b.includes(s));

export function SeatStep({ flight, passengers, order, orderId, busy, run, onOrder, onBack, onNext }: Props) {
  const seatMap = useEventStream<FlightState>(api.seatEventsUrl(flight.id));
  const [selected, setSelected] = useState<SeatID[]>(order?.seats ?? []);
  // A seat someone else grabs drops out of the pick live, before the server would reject it.
  const picked = selected.filter((id) => isPickable(seatMap.data, id, orderId));
  const held = order?.seats ?? [];

  // At the passenger limit a new pick replaces the oldest one.
  const toggle = (seat: SeatID) =>
    setSelected(picked.includes(seat) ? picked.filter((s) => s !== seat) : [...picked, seat].slice(-passengers));

  const proceed = async () => {
    const ok = await run(async () => {
      const id = orderId ?? (await api.createOrder(flight.id)).orderId;
      onOrder(id);
      if (!sameSeats(picked, held)) await api.holdSeats(id, picked);
    });
    if (ok) onNext();
  };

  const missing = passengers - picked.length;
  const subtitle = held.length
    ? "Changing seats restarts your 15-minute hold."
    : "Seats are held for 15 minutes once you continue. The map updates live.";
  return (
    <Card title={`Choose ${plural(passengers, "seat")}`} subtitle={subtitle}>
      {seatMap.error && <div className="error">{seatMap.error}</div>}
      <SeatMap flight={flight} seats={seatMap.data} orderId={orderId} selected={picked} editable={!busy} onToggle={toggle} />
      <StepFooter onBack={onBack} busy={busy} onNext={proceed} nextDisabled={missing !== 0}
        nextLabel={missing > 0 ? `Pick ${plural(missing, "more seat")}` : `Hold ${picked.join(", ")} & continue`} />
    </Card>
  );
}
