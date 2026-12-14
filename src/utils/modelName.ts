export const MODEL_NAME_LIMIT = 120;

export function checkpointModelName(run: string, checkpoint: string) {
  const name = `${run} · ${checkpoint}`;
  const characters = Array.from(name);
  if (characters.length <= MODEL_NAME_LIMIT) return name;

  // Keep the checkpoint suffix visible, including its epoch or metric.
  const suffixLength = Math.min(
    Array.from(checkpoint).length + 3,
    MODEL_NAME_LIMIT - 2,
  );
  return (
    characters.slice(0, MODEL_NAME_LIMIT - suffixLength - 1).join("") +
    "…" +
    characters.slice(-suffixLength).join("")
  );
}
