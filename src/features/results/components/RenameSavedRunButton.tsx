import { useState } from "react";
import { api } from "@/api/client";
import { endpoints } from "@/api/endpoints";
import type { SavedRun } from "@/api/studioTypes";
import type { HubProps } from "@/app/types";
import { Field } from "@/components/ui/Field";

export function RenameSavedRunButton({
  run,
  busy,
  act,
}: { run: SavedRun } & Pick<HubProps, "busy" | "act">) {
  const [draft, setDraft] = useState<string | null>(null);
  if (draft === null)
    return (
      <button
        className="secondary small"
        disabled={busy}
        onClick={() => setDraft(run.name)}
      >
        Edit run name
      </button>
    );
  const name = draft.trim();
  return (
    <form
      className="button-group"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy || !name || name === run.name) return;
        void act(async () => {
          await api(endpoints.studio.detail(run.id), {
            method: "PATCH",
            body: JSON.stringify({ name }),
          });
          setDraft(null);
        }, "Saved run renamed.");
      }}
    >
      <Field label="Run name">
        <input
          autoFocus
          value={draft}
          maxLength={120}
          disabled={busy}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !busy) setDraft(null);
          }}
        />
      </Field>
      <button type="submit" disabled={busy || !name || name === run.name}>
        Save
      </button>
      <button
        type="button"
        className="secondary small"
        disabled={busy}
        onClick={() => setDraft(null)}
      >
        Cancel
      </button>
    </form>
  );
}
