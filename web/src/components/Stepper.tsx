export const STEPS = [
  { id: "search", label: "Search" },
  { id: "results", label: "Flights" },
  { id: "seats", label: "Seats" },
  { id: "baggage", label: "Baggage" },
  { id: "review", label: "Review" },
  { id: "payment", label: "Payment" },
] as const;

export type Step = (typeof STEPS)[number]["id"];

export const stepIndex = (step: Step) => STEPS.findIndex((s) => s.id === step);

interface Props {
  current: Step;
  earliest: Step;
  locked: boolean;
  onSelect: (step: Step) => void;
}

// Progress bar; finished steps from earliest onward can be revisited while the order is open.
export function Stepper({ current, earliest, locked, onSelect }: Props) {
  const at = stepIndex(current);
  return (
    <ol className="stepper">
      {STEPS.map((s, i) => (
        <li key={s.id} className={i < at ? "done" : i === at ? "current" : ""}>
          <button disabled={locked || i >= at || i < stepIndex(earliest)} onClick={() => onSelect(s.id)}>
            <span className="dot">{i < at ? "✓" : i + 1}</span>
            {s.label}
          </button>
        </li>
      ))}
    </ol>
  );
}
