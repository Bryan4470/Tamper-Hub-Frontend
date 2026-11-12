import { useEffect, useState } from "react";
import { api } from "@/api/client";
import { endpoints } from "@/api/endpoints";
import { emptyPage, type Page, type Row } from "@/api/types";

export function useJobs(status: string, kind: string, revision: number) {
  const [data, setData] = useState<Page>(emptyPage);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    setData(emptyPage);
    setError("");
    setLoading(true);
    const load = async () => {
      try {
        const items: Row[] = [];
        let total = 0;
        for (let offset = 0; ;) {
          const page = await api<Page>(
            endpoints.jobs.list(status, 100, offset),
            {
              signal: controller.signal,
            },
          );
          total = page.total;
          items.push(...page.items.filter((job) => !kind || job.kind === kind));
          offset += page.items.length;
          if (!kind || offset >= total || !page.items.length) break;
        }
        if (!controller.signal.aborted) {
          setData({
            items,
            total: kind ? items.length : total,
            offset: 0,
            limit: items.length,
          });
          setError("");
        }
      } catch (reason) {
        if (!controller.signal.aborted) setError((reason as Error).message);
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          timer = setTimeout(load, 5000);
        }
      }
    };
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [status, kind, revision]);
  return { data, error, loading };
}
