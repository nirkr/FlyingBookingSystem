import { useCallback, useSyncExternalStore } from "react";

const subscribe = (notify: () => void) => {
  window.addEventListener("storage", notify);
  window.addEventListener("local-flag", notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener("local-flag", notify);
  };
};

// A boolean kept in localStorage and shared by every component that reads it.
export function useLocalFlag(key: string): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, () => localStorage.getItem(key) === "on");
  const set = useCallback((next: boolean) => {
    if (next) localStorage.setItem(key, "on");
    else localStorage.removeItem(key);
    window.dispatchEvent(new Event("local-flag"));
  }, [key]);
  return [on, set];
}
