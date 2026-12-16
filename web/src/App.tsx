import { useState } from "react";
import { api } from "./api";
import { FlightList } from "./components/FlightList";
import { OrderPanel } from "./components/OrderPanel";
import { Outcome } from "./components/Outcome";
import { PayForm } from "./components/PayForm";
import { ReviewStep } from "./components/ReviewStep";
import { SearchForm } from "./components/SearchForm";
import { SeatStep } from "./components/SeatStep";
import { Stepper, type Step } from "./components/Stepper";
import { addDays, today } from "./format";
import { Lab } from "./lab/Lab";
import { isEditable, isFinal, type Flight, type OrderState, type SearchQuery } from "./types";
import { useAction } from "./useAction";
import { useAsync } from "./useAsync";
import { useEventStream } from "./useEventStream";
import { useHash } from "./useHash";

const tomorrow = addDays(today(), 1);
const initialQuery: SearchQuery = { from: "TLV", to: "LHR", dateFrom: tomorrow, dateTo: addDays(tomorrow, 3), passengers: 1 };

export function App() {
  const [step, setStep] = useState<Step>("search");
  const [query, setQuery] = useState(initialQuery);
  const [flight, setFlight] = useState<Flight | null>(null);
  const [orderId, setOrderId] = useState<string | null>(null);
  const { busy, error, run, clearError } = useAction();
  const airports = useAsync(api.airports, "airports");
  const airportList = airports.data ?? [];
  const lab = useHash() === "#lab";
  const orderStream = useEventStream<OrderState>(orderId ? api.orderEventsUrl(orderId) : null, (o) => isFinal(o.status));

  const order = orderStream.data;
  const open = !order || isEditable(order.status);
  // Once payment starts the workflow owns the flow; the UI follows it to the payment step.
  const current: Step = open ? step : "payment";

  const go = (next: Step) => { clearError(); setStep(next); };
  const startOver = () => { setOrderId(null); setFlight(null); go("search"); };
  const selectFlight = (f: Flight) => { setFlight(f); go("seats"); };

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
        onOrder={setOrderId} onBack={orderId ? undefined : () => go("search")} onNext={() => go("review")} />;
    }
    if (!order) return <p className="muted center">Loading your order…</p>;
    if (isFinal(order.status)) return <Outcome order={order} flight={flight} onRestart={startOver} />;
    if (current === "review") {
      return <ReviewStep flight={flight} order={order} onBack={() => go("seats")} onNext={() => go("payment")} />;
    }
    return <PayForm order={order} busy={busy} run={run} onBack={() => go("review")} />;
  };

  const withSummary = flight && current !== "search" && !(order && isFinal(order.status));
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
        <div className="stack">
          {[error, airports.error, orderStream.error].filter(Boolean).map((e) => (
            <div key={e} className="error" onClick={clearError}>{e}</div>
          ))}
          {stepView()}
        </div>
        {withSummary && (
          <OrderPanel flight={flight} passengers={query.passengers} order={order}
            onStartOver={open ? startOver : undefined} />
        )}
      </main>}
    </div>
  );
}
