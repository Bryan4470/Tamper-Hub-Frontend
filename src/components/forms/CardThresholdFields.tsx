import { Field } from "@/components/ui/Field";
import { cardTypes } from "@/utils/cardThresholds";

export function CardThresholdFields({
  values,
  onChange,
}: {
  values: Record<string, string>;
  onChange: (values: Record<string, string>) => void;
}) {
  return (
    <>
      {cardTypes.map((card) => (
        <Field key={card} label={card + " threshold"}>
          <input
            type="number"
            min="0"
            max="1"
            step="any"
            placeholder="Saved threshold"
            value={values[card] ?? ""}
            onChange={(event) => {
              const next = { ...values };
              if (event.target.value === "") delete next[card];
              else next[card] = event.target.value;
              onChange(next);
            }}
          />
        </Field>
      ))}
    </>
  );
}
