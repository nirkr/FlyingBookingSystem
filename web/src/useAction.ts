import { useCallback, useState } from "react";
import { errorMessage } from "./api";

export type Run = (action: () => Promise<unknown>) => Promise<boolean>;

// Runs a user action, tracking busy state and the last error; resolves to whether it succeeded.
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run: Run = useCallback(async (action) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  const clearError = useCallback(() => setError(null), []);
  return { busy, error, run, clearError };
}
