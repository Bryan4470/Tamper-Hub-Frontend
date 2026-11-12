import type { ComparisonSource } from "@/features/comparison/types";
import { Field } from "@/components/ui/Field";

export function ComparisonSourcePicker({
  sources,
  selected,
  onChange,
}: {
  sources: ComparisonSource[];
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  return (
    <fieldset className="comparison-source-picker">
      <legend>Candidate evidence · {selected.length} selected</legend>
      <Field label="Add candidate">
        <select
          value=""
          disabled={selected.length >= 5}
          onChange={(e) => {
            if (e.target.value) onChange([...selected, e.target.value]);
          }}
        >
          <option value="">Choose saved evaluation or inference</option>
          {sources
            .filter((source) => !selected.includes(source.id))
            .map((source) => (
              <option key={source.id} value={source.id}>
                {source.name} · {source.model_name} · {source.kind}
              </option>
            ))}
        </select>
      </Field>
      {selected.length === 0 && (
        <p className="muted">
          Choose up to five candidates to compare against the baseline.
        </p>
      )}
      {selected.map((id, index) => {
        const source = sources.find((item) => item.id === id);
        return (
          <div className="comparison-selected-source" key={id}>
            <span>
              <strong>{source?.name || "Unavailable source"}</strong>
              <small>{source?.model_name || id}</small>
            </span>
            <button
              type="button"
              className="secondary small"
              aria-label={`Remove candidate ${index + 1}`}
              onClick={() => onChange(selected.filter((value) => value !== id))}
            >
              Remove
            </button>
          </div>
        );
      })}
    </fieldset>
  );
}
