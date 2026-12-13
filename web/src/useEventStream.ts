import { useEffect, useState } from "react";
import type { ApiError } from "./types";

// Subscribes to an SSE endpoint; closes on a server failure event or once isDone says the stream is finished.
export function useEventStream<T>(url: string | null, isDone: (value: T) => boolean = () => false) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setData(null);
    setError(null);
    if (!url) return;
    const source = new EventSource(url);
    source.addEventListener("update", (e) => {
      const value = JSON.parse((e as MessageEvent).data) as T;
      setData(value);
      if (isDone(value)) source.close();
    });
    source.addEventListener("failure", (e) => {
      setError((JSON.parse((e as MessageEvent).data) as ApiError).error);
      source.close();
    });
    return () => source.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- isDone is a pure predicate
  }, [url]);

  return { data, error };
}
