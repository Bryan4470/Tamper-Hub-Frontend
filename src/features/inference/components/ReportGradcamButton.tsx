import { useEffect, useRef, useState } from "react";
import { api } from "@/api/client";
import type { GradcamBatch } from "@/api/studioTypes";
import type { HubProps } from "@/app/types";
import { Notice } from "@/components/ui/Notice";

export function ReportGradcamButton({
  path,
  go,
  provenance,
  label,
  disabled,
}: {
  path: string;
  go: HubProps["go"];
  provenance?: Record<string, string>;
  label: string;
  disabled?: boolean;
}) {
  const pending = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => pending.current?.abort(), []);
  async function prepare() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    try {
      const batch = await api<GradcamBatch>(path, {
        method: "POST",
        signal: controller.signal,
      });
      if (!controller.signal.aborted)
        go(
          "gradcam",
          JSON.stringify({
            batch,
            image_path: batch.input_path,
            card_type: batch.card_type || undefined,
            threshold: batch.threshold,
            checkpoint_path: provenance?.model || provenance?.checkpoint_path,
            config_path: provenance?.config,
          }),
        );
    } catch (err) {
      if (!controller.signal.aborted) setError((err as Error).message);
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className="secondary"
        disabled={disabled || busy}
        onClick={prepare}
      >
        {busy ? "Preparing images…" : label}
      </button>
      <Notice error>{error}</Notice>
    </>
  );
}
