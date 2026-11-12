import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import type { ResultRow, GradcamBatch } from "../src/api/studioTypes.ts";

export async function saveGradcamBatch(
  workspace: string,
  rows: ResultRow[],
  source: string,
  outcome: string,
): Promise<GradcamBatch> {
  if (!rows.length) throw new Error("No images match this CSV and outcome.");
  if (rows.some((row) => !isAbsolute(String(row.image_path || ""))))
    throw new Error(
      "Some images have missing or relative paths. Absolute server image paths are required.",
    );
  const cards = [...new Set(rows.map((row) => String(row.card_type || "")))];
  const thresholds = [
    ...new Set(
      rows.map((row) =>
        row.threshold == null || row.threshold === ""
          ? null
          : Number(row.threshold),
      ),
    ),
  ];
  const threshold =
    thresholds.length === 1 &&
    thresholds[0] !== null &&
    Number.isFinite(thresholds[0])
      ? thresholds[0]
      : null;
  const directory = join(workspace, "gradcam-inputs");
  await mkdir(directory, { recursive: true });
  const input_path = join(directory, `${randomUUID()}.csv`);
  const quote = (value: unknown) =>
    `"${String(value ?? "").replaceAll('"', '""')}"`;
  await writeFile(
    input_path,
    "image_path,card_type\n" +
      rows
        .map((row) => [row.image_path, row.card_type].map(quote).join(","))
        .join("\n") +
      "\n",
    { flag: "wx", mode: 0o600 },
  );
  return {
    input_path,
    total: rows.length,
    source_csv: source,
    outcome,
    card_type: cards.length === 1 ? cards[0] : "",
    threshold,
  };
}
