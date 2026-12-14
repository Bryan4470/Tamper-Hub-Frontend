import { useState } from "react";
import { CardThresholdFields } from "@/components/forms/CardThresholdFields";

export function EpochThresholdForm({
  thresholds,
  onApply,
}: {
  thresholds: Record<string, string>;
  onApply: (thresholds: Record<string, string>) => void;
}) {
  const [draft, setDraft] = useState(thresholds);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onApply(draft);
      }}
    >
      <div className="form-grid">
        <CardThresholdFields values={draft} onChange={setDraft} />
      </div>
      <p className="muted">
        Leave a card type blank to use its saved decisions.
      </p>
      <button type="submit">Apply thresholds</button>
      <button
        type="button"
        className="secondary"
        onClick={() => {
          setDraft({});
          onApply({});
        }}
      >
        Restore saved thresholds
      </button>
    </form>
  );
}
