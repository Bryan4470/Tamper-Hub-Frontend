import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDatasetCsvReader } from "./datasetCsv.ts";

test("CSV browsing paginates, resolves relative images and rejects escapes", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "dataset-csv-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, "image.png"), "fixture");
  const csv = join(root, "data.csv");
  await writeFile(
    csv,
    "image_path,fraud_type\n" +
      Array.from({ length: 14 }, () => "image.png,genuine\n").join(""),
  );
  const reader = createDatasetCsvReader([root]);
  assert.equal((await reader.read(csv, 0)).items.length, 12);
  assert.equal((await reader.read(csv, 12)).items.length, 2);
  assert.equal((await reader.read(csv, 0, 0)).path, join(root, "image.png"));
  await symlink("/etc/passwd", join(root, "escape.csv"));
  await assert.rejects(reader.read(join(root, "escape.csv"), 0), /outside/);
  await writeFile(csv, "image_path\n/etc/passwd\n");
  await assert.rejects(reader.read(csv, 0, 0), /outside/);
});
