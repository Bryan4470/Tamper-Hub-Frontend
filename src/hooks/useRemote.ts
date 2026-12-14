import { useEffect, useRef, useState } from "react";
import { api } from "@/api/client";

export function useRemote<T>(
  path: string | null,
  initial: T,
  refresh = 0,
  interval = 5000,
  {
    timeoutMs = 0,
    keepOnRefresh = false,
    priority = "auto",
  }: {
    timeoutMs?: number;
    keepOnRefresh?: boolean;
    priority?: RequestPriority;
  } = {},
) {
  const [data, setData] = useState<T>(initial),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  const lastLoaded = useRef<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let active = true,
      timer: ReturnType<typeof setTimeout>;
    setError("");
    if (!path) {
      lastLoaded.current = null;
      setData(initial);
      setLoading(false);
      return;
    }
    if (!keepOnRefresh || lastLoaded.current !== path) {
      lastLoaded.current = null;
      setLoading(true);
      setData(initial);
    }
    const load = async () => {
      const timeout = new AbortController();
      const deadline = timeoutMs
        ? setTimeout(() => timeout.abort(), timeoutMs)
        : undefined;
      try {
        const signal = timeoutMs
          ? AbortSignal.any([controller.signal, timeout.signal])
          : controller.signal;
        const value = await api<T>(path, { signal, priority });
        if (active) {
          lastLoaded.current = path;
          setData(value);
          setError("");
        }
      } catch (e) {
        if (active)
          setError(
            timeout.signal.aborted
              ? "The request timed out. Use Refresh saved results to retry."
              : (e as Error).message,
          );
      } finally {
        clearTimeout(deadline);
        if (active) {
          setLoading(false);
          if (interval > 0) timer = setTimeout(load, interval);
        }
      }
    };
    load();
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [path, refresh, interval, timeoutMs, keepOnRefresh, priority]); // initial values are intentionally not effect dependencies
  return { data, error, loading };
}
