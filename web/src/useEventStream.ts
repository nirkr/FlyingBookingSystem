import { useEffect, useRef, useState } from "react";
import { parseEvent } from "./api";
import type { ApiError } from "./types";

// Subscribes to an SSE endpoint; closes on a server failure event or once isDone says the stream is finished.
export function useEventStream<T>(url: string | null, isDone: (value: T) => boolean = () => false) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const done = useRef(isDone);
  useEffect(() => { done.current = isDone; });

  useEffect(() => {
    setData(null);
    setError(null);
    if (!url) return;
    const source = new EventSource(url);
    source.addEventListener("update", (e) => {
      const value = parseEvent<T>(e);
      setData(value);
      if (done.current(value)) source.close();
    });
    source.addEventListener("failure", (e) => {
      setError(parseEvent<ApiError>(e).error);
      source.close();
    });
    return () => source.close();
  }, [url]);

  return { data, error };
}
