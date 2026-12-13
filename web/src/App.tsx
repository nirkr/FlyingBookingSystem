import { useEffect, useState } from "react";
import { api, RequestError } from "./api";
import { FlightList } from "./components/FlightList";
import { OrderPanel } from "./components/OrderPanel";
import { SeatMap } from "./components/SeatMap";
import { isFinal, type Flight, type FlightState, type OrderState, type SeatID } from "./types";
import { useEventStream } from "./useEventStream";

export function App() {
  const [flights, setFlights] = useState<Flight[]>([]);
  const [flightId, setFlightId] = useState<string | null>(null);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [selected, setSelected] = useState<SeatID[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const seatStream = useEventStream<FlightState>(flightId ? api.seatEventsUrl(flightId) : null);
  const orderStream = useEventStream<OrderState>(orderId ? api.orderEventsUrl(orderId) : null, (o) => isFinal(o.status));
  const order = orderStream.data;
  const flight = flights.find((f) => f.id === flightId);
  const heldKey = order?.seats.join(",");

  useEffect(() => {
    api.flights().then(setFlights).catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    if (order) setSelected(order.seats);
  }, [heldKey]); // eslint-disable-line react-hooks/exhaustive-deps -- reset only when the held set changes

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof RequestError ? e.body.error : String(e));
    } finally {
      setBusy(false);
    }
  }

  const startOrder = () => run(async () => setOrderId((await api.createOrder(flightId!)).orderId));
  const holdSeats = () => run(() => api.holdSeats(orderId!, selected));
  const pay = (code: string) => run(() => api.pay(orderId!, code));
  const restart = () => { setOrderId(null); setSelected([]); setError(null); };
  const toggle = (seat: SeatID) =>
    setSelected((cur) => (cur.includes(seat) ? cur.filter((s) => s !== seat) : [...cur, seat]));

  const editable = !!order && (order.status === "CREATED" || order.status === "SEATS_HELD");
  return (
    <div className="app">
      <header>
        <h1>✈ Flight Booking</h1>
        <span className="muted">Seats are held for 15 minutes · powered by Temporal</span>
      </header>
      {error && <div className="error" onClick={() => setError(null)}>{error}</div>}
      {seatStream.error && <div className="error">{seatStream.error}</div>}
      {orderStream.error && <div className="error">{orderStream.error}</div>}
      <main>
        <aside>
          <h2>Flights</h2>
          <FlightList flights={flights} selectedId={flightId} locked={!!orderId}
            onSelect={(id) => { setFlightId(id); setSelected([]); }} />
          {flightId && !orderId && <button className="primary" disabled={busy} onClick={startOrder}>Start booking</button>}
          {orderId && (
            <OrderPanel order={order} selected={selected} busy={busy} onHold={holdSeats} onPay={pay} onRestart={restart} />
          )}
        </aside>
        <section>
          {flight ? (
            <SeatMap flight={flight} seats={seatStream.data} orderId={orderId} selected={selected}
              editable={editable && !busy} onToggle={toggle} />
          ) : (
            <p className="muted">Pick a flight to see its seats live.</p>
          )}
        </section>
      </main>
    </div>
  );
}
