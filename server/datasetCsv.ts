import { realpath, stat } from "node:fs/promises";
import { dirname, extname, isAbsolute, relative, resolve } from "node:path";
import { csvRows } from "./csv.ts";

export function createDatasetCsvReader(roots: string[]) {
  async function safe(path: string) {
    const canonical = await realpath(path);
    const allowed = await Promise.all(
      roots.map((root) => realpath(root).catch(() => root)),
    );
    if (
      !allowed.some((root) => {
        const rel = relative(root, canonical);
        return rel !== ".." && !rel.startsWith("../") && !isAbsolute(rel);
      })
    )
      throw new Error("Path is outside configured image roots");
    return canonical;
  }
  async function read(path: string, offset: number, imageIndex?: number) {
    const csv = await safe(path);
    if (!/\.csv(\.gz)?$/i.test(csv)) throw new Error("Select a CSV file");
    const items = [];
    let total = 0;
    for await (const row of csvRows(csv)) {
      const index = total++;
      if (imageIndex !== undefined && index === imageIndex) {
        if (!row.image_path) throw new Error("This row has no image_path");
        const image = await safe(resolve(dirname(csv), String(row.image_path)));
        const types: Record<string, string> = {
          ".jpg": "image/jpeg",
          ".jpeg": "image/jpeg",
          ".png": "image/png",
          ".webp": "image/webp",
          ".bmp": "image/bmp",
        };
        const contentType = types[extname(image).toLowerCase()];
        if (!contentType || !(await stat(image)).isFile())
          throw new Error("Unsupported image file");
        return { path: image, contentType, items, total };
      }
      if (imageIndex === undefined && index >= offset && items.length < 12)
        items.push({ index, values: row });
    }
    if (imageIndex !== undefined) throw new Error("CSV row not found");
    return { items, total };
  }
  return { read };
}
