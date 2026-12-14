import { useState } from "react";
import { api } from "./api";
import { BaggageStep } from "./components/BaggageStep";
import { FlightList } from "./components/FlightList";
import { OrderPanel } from "./components/OrderPanel";
import { Outcome } from "./components/Outcome";
import { PayForm } from "./components/PayForm";
import { ReviewStep } from "./components/ReviewStep";
import { SearchForm } from "./components/SearchForm";
import { SeatStep } from "./components/SeatStep";
import { Stepper, type Step } from "./components/Stepper";
import { addDays, isoDate } from "./format";
import { isEditable, isFinal, type Flight, type OrderState, type SearchQuery } from "./types";
import { useAction } from "./useAction";
import { useAsync } from "./useAsync";
import { useEventStream } from "./useEventStream";

const tomorrow = addDays(isoDate(new Date()), 1);
const initialQuery: SearchQuery = { from: "TLV", to: "LHR", dateFrom: tomorrow, dateTo: addDays(tomorrow, 3), passengers: 1 };

export function App() {
  const [step, setStep] = useState<Step>("search");
  const [query, setQuery] = useState(initialQuery);
  const [flight, setFlight] = useState<Flight | null>(null);
  const [orderId, setOrderId] = useState<string | null>(null);
  const { busy, error, run, clearError } = useAction();
  const catalog = useAsync(() => Promise.all([api.airports(), api.baggage()]), "catalog");
  const orderStream = useEventStream<OrderState>(orderId ? api.orderEventsUrl(orderId) : null, (o) => isFinal(o.status));

  const order = orderStream.data;
  const [airports, baggageOptions] = catalog.data ?? [[], []];
  const baggage = baggageOptions.find((b) => b.id === (order?.baggage ?? "PERSONAL"));
  const open = !order || isEditable(order.status);
  // Once payment starts the workflow owns the flow; the UI follows it to the payment step.
  const current: Step = open ? step : "payment";

  const go = (next: Step) => { clearError(); setStep(next); };
  const startOver = () => { setOrderId(null); setFlight(null); go("search"); };
  const search = (q: SearchQuery) => { setQuery(q); go("results"); };
  const selectFlight = (f: Flight) => { setFlight(f); go("seats"); };

  const stepView = () => {
    if (current === "search") return <SearchForm airports={airports} initial={query} onSearch={search} />;
    if (current === "results" || !flight) {
      return <FlightList query={query} airports={airports} onEdit={() => go("search")} onSelect={selectFlight} />;
    }
    if (current === "seats") {
      return <SeatStep flight={flight} passengers={query.passengers} order={order} orderId={orderId} busy={busy} run={run}
        onOrder={setOrderId} onBack={orderId ? undefined : () => go("results")} onNext={() => go("baggage")} />;
    }
    if (!order) return <p className="muted center">Loading your order…</p>;
    if (isFinal(order.status)) return <Outcome order={order} flight={flight} onRestart={startOver} />;
    if (current === "baggage") {
      return <BaggageStep options={baggageOptions} order={order} busy={busy} run={run} onBack={() => go("seats")} onNext={() => go("review")} />;
    }
    if (current === "review") {
      return <ReviewStep flight={flight} order={order} baggage={baggage} onBack={() => go("baggage")} onNext={() => go("payment")} />;
    }
    return <PayForm order={order} busy={busy} run={run} onBack={() => go("review")} />;
  };

  const withSummary = flight && current !== "search" && current !== "results" && !(order && isFinal(order.status));
  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <button className="brand" onClick={open ? startOver : undefined}>✈ SkyHold</button>
          <Stepper current={current} earliest={orderId ? "seats" : "search"} locked={!open || busy} onSelect={go} />
        </div>
      </header>
      {current === "search" && (
        <div className="hero">
          <h1>Find your next flight</h1>
          <p>Live seat maps · 15-minute seat holds · instant confirmation</p>
        </div>
      )}
      <main className={withSummary ? "page with-summary" : "page"}>
        <div className="stack">
          {[error, catalog.error, orderStream.error].filter(Boolean).map((e) => (
            <div key={e} className="error" onClick={clearError}>{e}</div>
          ))}
          {stepView()}
        </div>
        {withSummary && (
          <OrderPanel flight={flight} passengers={query.passengers} order={order} baggage={baggage}
            onStartOver={open ? startOver : undefined} />
        )}
      </main>
    </div>
  );
}
