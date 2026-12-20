import { useCallback, useMemo, useState } from "react";
import { api } from "./api";
import { FlightList } from "./components/FlightList";
import { OrderPanel } from "./components/OrderPanel";
import { Outcome } from "./components/Outcome";
import { PayForm } from "./components/PayForm";
import { ReviewStep } from "./components/ReviewStep";
import { SearchForm } from "./components/SearchForm";
import { SeatStep } from "./components/SeatStep";
import { Stepper, type Step } from "./components/Stepper";
import { TracePanel } from "./components/TracePanel";
import { TripBar } from "./components/TripBar";
import { e2eResume } from "./e2eResume";
import { addDays, today } from "./format";
import { Lab } from "./lab/Lab";
import { isEditable, isFinal, type Airport, type Flight, type OrderState, type SearchQuery } from "./types";
import { useAction } from "./useAction";
import { useAsync } from "./useAsync";
import { useEventStream } from "./useEventStream";
import { useHash } from "./useHash";
import { useLocalFlag } from "./useLocalFlag";

const NO_AIRPORTS: Airport[] = [];
const isFinalOrder = (o: OrderState) => isFinal(o.status);
const newer = (a: OrderState | null, b: OrderState | null) => (!a || (b && b.version > a.version) ? b : a);
const tomorrow = addDays(today(), 1);
const initialQuery: SearchQuery = { from: "TLV", to: "LHR", dateFrom: tomorrow, dateTo: addDays(tomorrow, 3), passengers: 1 };

export function App() {
  const [resume] = useState(e2eResume);
  const [step, setStep] = useState<Step>(resume ? "payment" : "search");
  const [query, setQuery] = useState(initialQuery);
  const [flight, setFlight] = useState<Flight | null>(resume?.flight ?? null);
  const [orderId, setOrderId] = useState<string | null>(resume?.orderId ?? null);
  // An action's reply can beat the stream's next tick, so the newest of the two is shown.
  const [reply, setReply] = useState<OrderState | null>(null);
  const { busy, error, run, clearError } = useAction();
  const airports = useAsync(api.airports, "airports");
  const airportList = airports.data ?? NO_AIRPORTS;
  const [confirming, setConfirming] = useState(false);
  const lab = useHash() === "#lab";
  const [trace, setTrace] = useLocalFlag("trace");
  const hideTrace = useCallback(() => setTrace(false), [setTrace]);
  const orderStream = useEventStream<OrderState>(orderId ? api.orderEventsUrl(orderId) : null, isFinalOrder);

  const order = useMemo(() => newer(orderStream.data, reply?.orderId === orderId ? reply : null), [orderStream.data, reply, orderId]);
  const open = !order || isEditable(order.status);
  // Once payment starts the workflow owns the flow; the UI follows it to the payment step.
  const current: Step = open ? step : "payment";

  const go = useCallback((next: Step) => { clearError(); setStep(next); }, [clearError]);
  const reset = useCallback(() => { setConfirming(false); setOrderId(null); setReply(null); setFlight(null); go("search"); }, [go]);
  const selectFlight = useCallback((f: Flight) => { setFlight(f); go("seats"); }, [go]);
  const held = useMemo(() => order?.seats ?? [], [order]);

  // Releasing seats cancels the order server-side, so the hold doesn't linger for 15 minutes.
  const release = useCallback(async () => {
    if (!orderId) return reset();
    if (await run(() => api.cancel(orderId))) reset();
    else setConfirming(false);
  }, [orderId, run, reset]);
  const startOver = useCallback(() => {
    // Any order may hold seats the stream hasn't shown yet, so always confirm before cancelling it.
    if (!orderId) return reset();
    setConfirming(true);
  }, [orderId, reset]);
  const keepSeats = useCallback(() => setConfirming(false), []);
  const toSeats = useCallback(() => go("seats"), [go]);
  const toReview = useCallback(() => go("review"), [go]);
  const toPayment = useCallback(() => go("payment"), [go]);
  const toSearch = useCallback(() => go("search"), [go]);

  const stepView = () => {
    // Search and results share one screen: the form on top, the matching flights right below.
    if (current === "search" || !flight) {
      return (
        <>
          <SearchForm airports={airportList} initial={query} onSearch={setQuery} />
          <FlightList query={query} airports={airportList} onSelect={selectFlight} />
        </>
      );
    }
    if (current === "seats") {
      return <SeatStep flight={flight} passengers={query.passengers} order={order} orderId={orderId} busy={busy} run={run}
        onOrder={setOrderId} onReply={setReply} onBack={orderId ? undefined : toSearch} onNext={toReview} />;
    }
    if (!order) return <p className="muted center">Loading your order…</p>;
    if (isFinal(order.status)) return <Outcome order={order} flight={flight} onRestart={reset} />;
    if (current === "review") {
      return <ReviewStep flight={flight} order={order} onBack={toSeats} onNext={toPayment} />;
    }
    return <PayForm order={order} busy={busy} run={run} onReply={setReply} onBack={toReview} />;
  };

  const withSummary = flight && current !== "search" && !(order && isFinal(order.status));
  // Start over is offered while the order is still editable; hidden while paying and on the outcome.
  const withBar = withSummary && open;
  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <button className="brand" onClick={open ? startOver : undefined}>✈ SkyHold</button>
          {!lab && <Stepper current={current} earliest={orderId ? "seats" : "search"} locked={!open || busy} onSelect={go} />}
          <a className="toplink" href={lab ? "#" : "#lab"}>{lab ? "← Book a flight" : "Lab"}</a>
        </div>
      </header>
      {lab && <main className="page"><Lab /></main>}
      {!lab && current === "search" && (
        <div className="hero">
          <h1>Find your next flight</h1>
          <p>Live seat maps · 15-minute seat holds · instant confirmation</p>
        </div>
      )}
      {!lab && <main className={withSummary ? "page with-summary" : "page"}>
        {withBar && (
          <TripBar held={held} expiresAt={order?.expiresAt} confirming={confirming} busy={busy}
            onStartOver={startOver} onKeep={keepSeats} onRelease={release} />
        )}
        <div className="stack">
          {[error, airports.error, orderStream.error].filter(Boolean).map((e) => (
            <div key={e} className="error" onClick={clearError}>{e}</div>
          ))}
          {stepView()}
        </div>
        {withSummary && (
          <OrderPanel flight={flight} passengers={query.passengers} order={order} />
        )}
      </main>}
      {trace && !lab && orderId && <TracePanel key={orderId} orderId={orderId} onHide={hideTrace} />}
    </div>
  );
}
