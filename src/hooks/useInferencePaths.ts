import { useEffect, useState } from "react";
import { api, submit } from "@/api/client";
import { baseUrl } from "@/api/config";
import { endpoints } from "@/api/endpoints";
import {
  readLegacyInputs,
  type InputType,
  type SavedInput,
} from "@/features/inference/utils/inputPaths";

type PathRecord = {
  id: string;
  path: string;
  label: string;
  input_type?: InputType;
  card_type?: string;
};

export function useInferencePaths(revision: number) {
  const key = `tamper.inference.inputs:${baseUrl()}`;
  const [items, setItems] = useState<SavedInput[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    async function read() {
      const records: SavedInput[] = [];
      for (let offset = 0; ;) {
        const page = await api<{ items: PathRecord[]; total: number }>(
          endpoints.inferencePaths.page(offset),
          { signal: controller.signal },
        );
        records.push(
          ...page.items.map((row) => ({
            id: row.id,
            label: row.label,
            cardType: row.card_type,
            path: row.path,
            type: row.input_type ?? ("image" as const),
          })),
        );
        offset += page.items.length;
        if (!page.items.length || offset >= page.total || !page.total) break;
      }
      const legacy = readLegacyInputs(key).filter(
        (old) =>
          !records.some(
            (row) => row.path === old.path && row.type === old.type,
          ),
      );
      if (!controller.signal.aborted) setItems([...records, ...legacy]);
    }
    read()
      .catch((cause) => {
        if (!controller.signal.aborted) setError((cause as Error).message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [key, revision, refresh]);

  async function mutate(
    type: InputType,
    path: string,
    work: () => Promise<unknown>,
  ) {
    setBusy(true);
    try {
      await work();
      const legacy = readLegacyInputs(key);
      const remaining = legacy.filter(
        (row) => row.type !== type || row.path !== path,
      );
      if (remaining.length !== legacy.length)
        localStorage.setItem(key, JSON.stringify(remaining));
    } finally {
      setRefresh((count) => count + 1);
      setBusy(false);
    }
  }
  const save = (type: InputType, path: string, cardType: string) =>
    mutate(type, path, () =>
      submit(
        endpoints.inferencePaths.create,
        {
          path,
          input_type: type,
          ...(type === "directory" && { card_type: cardType }),
          label: (path.split("/").filter(Boolean).pop() || path).slice(0, 120),
        },
        false,
      ),
    );
  const remove = (row: SavedInput) =>
    mutate(row.type, row.path, () =>
      row.id
        ? api(endpoints.inferencePaths.detail(row.id), { method: "DELETE" })
        : Promise.resolve(),
    );
  return { items, error, loading, busy, save, remove };
}
