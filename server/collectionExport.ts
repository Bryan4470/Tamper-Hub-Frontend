import { readdir, lstat, mkdir, writeFile, rename, rm } from "node:fs/promises";
import {
  join,
  extname,
  resolve,
  relative,
  isAbsolute,
  dirname,
} from "node:path";
import { randomUUID } from "node:crypto";

export const collectionRoot = "/mnt5/auto-ekyc/idphysicaltamper";
export const collectionOutput =
  "/mnt5/dataset/tamper/tamper_csv/data/data_collection_export";
const cards: Record<string, string> = {
  mykadfront: "mykadfront",
  mykadback: "mykadback",
  mykadfornt: "mykadfront",
  mykadfront_2026: "mykadfront_2026",
  mykadback_2026: "mykadback_2026",
};
const images = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".bmp",
  ".webp",
  ".tif",
  ".tiff",
]);
function invalid(message: string) {
  return Object.assign(new Error(message), { status: 400 });
}
function inside(root: string, path: string) {
  const rel = relative(root, path);
  return !isAbsolute(rel) && rel !== ".." && !rel.startsWith("../");
}
async function noLinks(path: string) {
  let current = resolve(path);
  while (true) {
    try {
      if ((await lstat(current)).isSymbolicLink())
        throw invalid("Symbolic link paths are not supported");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    if (dirname(current) === current) break;
    current = dirname(current);
  }
}
function filename(name: string) {
  const parts = name
    .split("/")
    .filter((part) => !cards[part] && part !== "crop");
  const tokens: string[] = [];
  for (const part of parts) {
    const next = part.split("_");
    // A scenario's class replaces the class suffix of its collection name.
    if (
      ["genuine", "tamper"].includes(next[0]) &&
      ["genuine", "tamper"].includes(tokens.at(-1) || "")
    )
      tokens.pop();
    let overlap = Math.min(tokens.length, next.length);
    while (
      overlap &&
      tokens.slice(-overlap).join("_") !== next.slice(0, overlap).join("_")
    )
      overlap--;
    tokens.push(...next.slice(overlap));
  }
  return tokens.join("_");
}
export function createCollectionExporter(
  root = collectionRoot,
  output = collectionOutput,
) {
  root = resolve(root);
  output = resolve(output);
  function source(name: string) {
    if (
      !name ||
      name.split("/").some((part) => !part || part === "." || part === "..") ||
      /[\\\0]/.test(name) ||
      isAbsolute(name)
    )
      throw invalid("Invalid folder name");
    return join(root, name);
  }
  async function scan(name: string) {
    const path = source(name);
    await noLinks(path);
    if (!(await lstat(path)).isDirectory())
      throw invalid(`Folder is unavailable: ${name}`);
    const rows: { image_path: string; card_type: string }[] = [];
    const folders: string[] = [];
    async function walk(dir: string) {
      folders.push(relative(root, dir));
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        const child = join(dir, entry.name);
        if (entry.isDirectory()) await walk(child);
        else if (
          entry.isFile() &&
          images.has(extname(entry.name).toLowerCase())
        ) {
          const parts = relative(root, child).split("/");
          let index = parts.length - 1;
          while (index >= 0 && !cards[parts[index]]) index--;
          if (index >= 0 && parts[index + 1] === "crop")
            rows.push({ image_path: child, card_type: cards[parts[index]] });
        }
      }
    }
    await walk(path);
    rows.sort((a, b) => a.image_path.localeCompare(b.image_path));
    return { rows, folders };
  }
  return {
    async list() {
      const items = [];
      for (const entry of await readdir(root, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        try {
          const { rows, folders } = await scan(entry.name);
          for (const name of folders) {
            if (!cards[name.split("/").at(-1)!]) continue;
            const counts: Record<string, number> = {};
            for (const row of rows.filter((row) =>
              inside(join(root, name), row.image_path),
            ))
              counts[row.card_type] = (counts[row.card_type] || 0) + 1;
            items.push({
              name,
              counts,
              image_count: Object.values(counts).reduce((a, b) => a + b, 0),
            });
          }
        } catch {
          items.push({
            name: entry.name,
            counts: {},
            image_count: 0,
            error: "Unable to read crop images",
          });
        }
      }
      items.sort((a, b) => a.name.localeCompare(b.name));
      return { source: root, destination: output, items };
    },
    async export(value: unknown) {
      const request = value as {
        folders?: unknown;
        destination?: unknown;
      } | null;
      const selections = request?.folders;
      if (
        !Array.isArray(selections) ||
        !selections.length ||
        selections.length > 1000
      )
        throw invalid("Select between 1 and 1,000 folders");
      const destination = request?.destination ?? output;
      if (
        typeof destination !== "string" ||
        (destination !== "source" &&
          (!isAbsolute(destination) || destination.includes("\0")))
      )
        throw invalid("Destination must be an absolute folder path");
      if (
        destination !== "source" &&
        ![root, dirname(output)].some((base) =>
          inside(base, resolve(destination)),
        )
      )
        throw invalid(
          `Destination must be within ${root} or ${dirname(output)}`,
        );
      const seen: string[] = [];
      for (const item of selections) {
        if (
          !item ||
          typeof item.name !== "string" ||
          !["genuine", "tamper"].includes(item.fraud_type)
        )
          throw invalid("Each folder requires a genuine or tamper fraud type");
        source(item.name);
        if (
          seen.some(
            (name) =>
              name === item.name ||
              name.startsWith(item.name + "/") ||
              item.name.startsWith(name + "/"),
          )
        )
          throw invalid("Select a parent folder or its subfolders, not both");
        seen.push(item.name);
      }
      const results = [];
      const targets = new Set<string>();
      for (const item of selections) {
        try {
          const folder = await scan(item.name);
          if (!folder.rows.length) throw invalid("No crop images found");
          const selectedPath = source(item.name);
          const collectionPath = cards[item.name.split("/").at(-1)!]
            ? dirname(selectedPath)
            : selectedPath;
          const target =
            destination === "source" ? collectionPath : resolve(destination);
          await noLinks(target);
          await mkdir(target, { recursive: true });
          for (const card of [
            ...new Set(folder.rows.map((row) => row.card_type)),
          ]) {
            const rows = folder.rows.filter((row) => row.card_type === card);
            const path = join(target, `${filename(item.name)}_${card}.csv`);
            if (targets.has(path))
              throw invalid(`Duplicate output filename: ${path}`);
            targets.add(path);
            const temporary = join(target, `.${randomUUID()}.tmp`);
            const quote = (text: string) =>
              /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
            try {
              await writeFile(
                temporary,
                "image_path,fraud_type,card_type\n" +
                  rows
                    .map(
                      (row) =>
                        `${quote(row.image_path)},${item.fraud_type},${card}\n`,
                    )
                    .join(""),
                { flag: "wx" },
              );
              await rename(temporary, path);
            } finally {
              await rm(temporary, { force: true });
            }
            results.push({
              name: item.name,
              path,
              row_count: rows.length,
              fraud_type: item.fraud_type,
              card_type: card,
            });
          }
        } catch (error) {
          results.push({ name: item.name, error: (error as Error).message });
        }
      }
      return { results };
    },
  };
}
