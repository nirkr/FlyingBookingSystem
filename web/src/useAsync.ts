import { useEffect, useState } from "react";
import { errorMessage } from "./api";

interface AsyncState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
}

// Loads once per key; keeps the previous data visible while a newer key loads, and drops stale responses.
export function useAsync<T>(load: () => Promise<T>, key: string): AsyncState<T> {
  const [state, setState] = useState<AsyncState<T>>({ data: null, error: null, loading: true });
  useEffect(() => {
    let current = true;
    setState((s) => (s.loading && !s.error ? s : { ...s, error: null, loading: true }));
    load().then(
      (data) => current && setState({ data, error: null, loading: false }),
      (e) => current && setState({ data: null, error: errorMessage(e), loading: false }),
    );
    return () => { current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key identifies the request
  }, [key]);
  return state;
}
