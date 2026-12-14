export const cardTypes = [
  "mykadfront",
  "mykadback",
  "mykadfront_2026",
  "mykadback_2026",
] as const;

export function thresholdDraft(values: Record<string, unknown> = {}) {
  const draft: Record<string, string> = {};
  for (const card of cardTypes) {
    const value = values[card];
    if (typeof value !== "string" && typeof value !== "number") continue;
    const cutoff = Number(value);
    if (
      String(value).trim() &&
      Number.isFinite(cutoff) &&
      cutoff >= 0 &&
      cutoff <= 1
    )
      draft[card] = String(cutoff);
  }
  return draft;
}

export function numericThresholds(values: Record<string, string>) {
  return Object.fromEntries(
    Object.entries(values).map(([card, value]) => [card, Number(value)]),
  );
}
