import type { ReactNode } from "react";

// Small layout primitives shared by every step.

export function Card({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      <header className="card-head">
        <h2>{title}</h2>
        {subtitle && <p className="muted">{subtitle}</p>}
      </header>
      {children}
    </section>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

interface FooterProps {
  onBack?: () => void;
  nextLabel: string;
  nextDisabled?: boolean;
  busy: boolean;
  onNext: () => void;
}

export function StepFooter({ onBack, nextLabel, nextDisabled, busy, onNext }: FooterProps) {
  return (
    <footer className="step-footer">
      {onBack ? <button className="ghost" disabled={busy} onClick={onBack}>← Back</button> : <span />}
      <button className="primary" disabled={busy || nextDisabled} onClick={onNext}>
        {busy ? "Working…" : nextLabel}
      </button>
    </footer>
  );
}
