import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  rm,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCollectionExporter } from "./collectionExport.ts";
import { csvRecords } from "./csv.ts";

test("collection exports split crop sides, escape CSV, replace safely and reject invalid requests", async () => {
  const temp = await mkdtemp(join(tmpdir(), "collection-export-"));
  try {
    const root = join(temp, "source"),
      output = join(temp, "output");
    for (const path of [
      "sample/mykadfront/crop/nested",
      "sample/mykadback/crop",
      "sample/mykadfront/raw",
      "empty",
    ])
      await mkdir(join(root, path), { recursive: true });
    for (const path of [
      'sample/mykadfront/crop/a,"b.png',
      "sample/mykadfront/crop/nested/c.JPG",
      "sample/mykadback/crop/d.png",
      "sample/mykadfront/raw/excluded.png",
      "sample/mykadfront/crop/metadata.json",
    ])
      await writeFile(join(root, path), "fixture");
    await symlink(
      join(root, "sample/mykadfront/raw/excluded.png"),
      join(root, "sample/mykadfront/crop/link.png"),
    );
    const store = createCollectionExporter(root, output);
    const list = await store.list();
    assert.equal(
      list.items.find((item) => item.name === "sample/mykadfront")?.image_count,
      2,
    );
    assert.deepEqual(
      list.items.map((item) => item.name),
      ["sample/mykadback", "sample/mykadfront"],
    );
    const side = await store.export({
      folders: [{ name: "sample/mykadback", fraud_type: "tamper" }],
    });
    assert.equal(side.results.length, 1);
    assert.equal(side.results[0].row_count, 1);
    assert.equal(side.results[0].path, join(output, "sample_mykadback.csv"));
    assert.match(
      await readFile(side.results[0].path!, "utf8"),
      /mykadback\/crop\/d.png,tamper,mykadback/,
    );
    const result = await store.export({
      folders: [
        { name: "sample", fraud_type: "tamper" },
        { name: "empty", fraud_type: "genuine" },
      ],
    });
    assert.equal(
      result.results
        .filter((item) => !item.error)
        .reduce((sum, item) => sum + (item.row_count || 0), 0),
      3,
    );
    assert.match(result.results[2].error!, /No crop images/);
    const rows = [];
    for await (const row of csvRecords(join(output, "sample_mykadfront.csv")))
      rows.push(row);
    assert.deepEqual(rows[0], ["image_path", "fraud_type", "card_type"]);
    assert.equal(rows.length, 3);
    assert(
      rows
        .slice(1)
        .every((row) => row[1] === "tamper" && row[0].includes("/crop/")),
    );
    assert(rows.some((row) => row[0].endsWith('a,"b.png')));
    await store.export({
      folders: [{ name: "sample", fraud_type: "genuine" }],
    });
    assert(
      !(await readFile(join(output, "sample_mykadfront.csv"), "utf8")).includes(
        ",tamper",
      ),
    );
    await mkdir(
      join(root, "v1_mykad26_tamper/tamper_islam_crop/mykadfront/crop"),
      { recursive: true },
    );
    await writeFile(
      join(root, "v1_mykad26_tamper/tamper_islam_crop/mykadfront/crop/a.jpg"),
      "fixture",
    );
    const nested = await store.export({
      destination: "source",
      folders: [
        { name: "v1_mykad26_tamper/tamper_islam_crop", fraud_type: "tamper" },
      ],
    });
    assert.equal(
      nested.results[0].path,
      join(
        root,
        "v1_mykad26_tamper/tamper_islam_crop/v1_mykad26_tamper_islam_crop_mykadfront.csv",
      ),
    );
    assert.match(
      await readFile(nested.results[0].path!, "utf8"),
      /,tamper,mykadfront/,
    );
    const genuineCard = "v1_mykad26_tamper/genuine/mykadfront";
    await mkdir(join(root, genuineCard, "crop"), { recursive: true });
    await writeFile(join(root, genuineCard, "crop/genuine.jpg"), "fixture");
    const genuine = await store.export({
      destination: "source",
      folders: [{ name: genuineCard, fraud_type: "genuine" }],
    });
    assert.equal(
      genuine.results[0].path,
      join(root, "v1_mykad26_tamper/genuine/v1_mykad26_genuine_mykadfront.csv"),
    );
    assert.match(
      await readFile(genuine.results[0].path!, "utf8"),
      /genuine\/mykadfront\/crop\/genuine.jpg,genuine,mykadfront/,
    );
    const custom = await store.export({
      destination: join(output, "custom"),
      folders: [{ name: "sample", fraud_type: "genuine" }],
    });
    assert.equal(custom.results.filter((item) => !item.error).length, 2);
    await assert.rejects(
      store.export({
        destination: "/etc",
        folders: [{ name: "sample", fraud_type: "tamper" }],
      }),
    );
    await symlink(join(root, "sample"), join(root, "alias"));
    const linked = await store.export({
      folders: [{ name: "alias/mykadfront", fraud_type: "tamper" }],
    });
    assert.match(linked.results[0].error!, /Symbolic link/);
    for (const folders of [
      [],
      [
        { name: "sample", fraud_type: "tamper" },
        { name: "sample/mykadfront", fraud_type: "genuine" },
      ],
      [{ name: "../escape", fraud_type: "tamper" }],
      [{ name: "sample", fraud_type: "unknown" }],
      [
        { name: "sample", fraud_type: "tamper" },
        { name: "sample", fraud_type: "genuine" },
      ],
    ])
      await assert.rejects(store.export({ folders }));
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
