import { useState } from "react";
import { Field } from "@/components/ui/Field";

export function EpochThresholdForm({
  thresholds,
  onApply,
}: {
  thresholds: Record<string, string>;
  onApply: (thresholds: Record<string, string>) => void;
}) {
  const [draft, setDraft] = useState({
    mykadfront: thresholds.mykadfront ?? "",
    mykadback: thresholds.mykadback ?? "",
  });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onApply(
          Object.fromEntries(
            Object.entries(draft).filter(([, value]) => value !== ""),
          ),
        );
      }}
    >
      <div className="form-grid">
        {(["mykadfront", "mykadback"] as const).map((card) => (
          <Field key={card} label={card + " threshold"}>
            <input
              type="number"
              min="0"
              max="1"
              step="any"
              placeholder="Saved threshold"
              value={draft[card]}
              onChange={(event) =>
                setDraft({ ...draft, [card]: event.target.value })
              }
            />
          </Field>
        ))}
      </div>
      <p className="muted">
        Leave a side blank to use its saved decisions. Each cutoff also applies
        to the corresponding 2026 card.
      </p>
      <button type="submit">Apply thresholds</button>
      <button
        type="button"
        className="secondary"
        onClick={() => {
          setDraft({ mykadfront: "", mykadback: "" });
          onApply({});
        }}
      >
        Restore saved thresholds
      </button>
    </form>
  );
}
