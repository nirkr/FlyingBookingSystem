import { useState } from "react";

interface Props {
  busy: boolean;
  onPay: (code: string) => void;
}

export function PayForm({ busy, onPay }: Props) {
  const [code, setCode] = useState("");
  const valid = /^\d{5}$/.test(code);
  return (
    <form className="pay" onSubmit={(e) => { e.preventDefault(); if (valid) onPay(code); }}>
      <input inputMode="numeric" maxLength={5} placeholder="5-digit code" value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
      <button type="submit" disabled={!valid || busy}>Pay</button>
    </form>
  );
}
