import { createDatasetCsvReader } from "./datasetCsv.ts";
import { realpath } from "node:fs/promises";
import { createCollectionExporter } from "./collectionExport.ts";
import { notebookItemsHandler } from "./notebookItemsHttp.ts";
import { createNotebookStore } from "./notebook.ts";
import { createReadStream } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { basename } from "node:path";
import { pipeline } from "node:stream/promises";
import { createStudioReader, studioRoots } from "./studio.ts";

export function studioMiddleware(
  reader = createStudioReader(studioRoots()),
  notebook = createNotebookStore(),
) {
  const handleItems = notebookItemsHandler();
  const collectionExporter = createCollectionExporter();
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const url = new URL(req.url || "/", "http://localhost");
    if (
      !url.pathname.startsWith("/studio-api/") ||
      url.pathname.startsWith("/studio-api/v1/codex/")
    ) {
      next();
      return;
    }
    const json = (status: number, value: unknown) => {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(JSON.stringify(value));
    };
    // Local results are same-origin only. Optional auth uses the shared bearer header.
    let crossOrigin = req.headers["sec-fetch-site"] === "cross-site";
    if (req.headers.origin) {
      try {
        crossOrigin ||= new URL(req.headers.origin).host !== req.headers.host;
      } catch {
        crossOrigin = true;
      }
    }
    if (crossOrigin) {
      json(403, {
        detail: "Saved results are only available to the same-origin frontend",
      });
      return;
    }
    if (
      process.env.TAMPER_STUDIO_TOKEN &&
      req.headers.authorization !== `Bearer ${process.env.TAMPER_STUDIO_TOKEN}`
    ) {
      json(401, {
        detail:
          "Saved results require a bearer token. Update connection settings.",
      });
      return;
    }
    if (url.pathname === "/studio-api/v1/dataset-csv") {
      const handleCsv = async () => {
        if (req.method !== "GET") {
          json(405, { detail: "Use GET" });
          return;
        }
        const offset = Number(url.searchParams.get("offset") || "0");
        const index = url.searchParams.has("index")
          ? Number(url.searchParams.get("index"))
          : undefined;
        if (
          ![offset, ...(index === undefined ? [] : [index])].every(
            (n) => Number.isSafeInteger(n) && n >= 0,
          )
        )
          throw new Error("Invalid row offset");
        const result = await createDatasetCsvReader(
          studioRoots().imageRoots || [],
        ).read(url.searchParams.get("path") || "", offset, index);
        if (result.path && result.contentType) {
          res.writeHead(200, {
            "Content-Type": result.contentType,
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
          });
          await pipeline(createReadStream(result.path), res);
        } else json(200, result);
      };
      handleCsv().catch((error) => {
        if (!res.headersSent) json(400, { detail: error.message });
        else res.destroy();
      });
      return;
    }
    if (url.pathname === "/studio-api/v1/collection-export") {
      const handleExport = async () => {
        if (req.method === "GET") {
          json(200, await collectionExporter.list());
          return;
        }
        if (req.method !== "POST") {
          res.setHeader("Allow", "GET, POST");
          json(405, { detail: "Use GET or POST" });
          return;
        }
        let body = "";
        for await (const chunk of req) {
          body += chunk.toString();
          if (Buffer.byteLength(body) > 1024 * 1024) {
            json(413, { detail: "Request too large" });
            return;
          }
        }
        let value;
        try {
          value = JSON.parse(body);
        } catch {
          json(400, { detail: "Invalid JSON" });
          return;
        }
        json(200, await collectionExporter.export(value));
      };
      void handleExport().catch((error: Error & { status?: number }) => {
        json(error.status || 500, {
          detail: error.status
            ? error.message
            : "Could not access collection storage. Check paths and server permissions.",
        });
      });
      return;
    }
    if (
      url.pathname === "/studio-api/v1/notebook/items" ||
      url.pathname.startsWith("/studio-api/v1/notebook/items/")
    ) {
      void handleItems(req, res, url);
      return;
    }
    if (url.pathname === "/studio-api/v1/notebook") {
      const handleNotebook = async () => {
        if (req.method === "GET") {
          json(200, await notebook.read());
          return;
        }
        if (req.method !== "PUT") {
          res.setHeader("Allow", "GET, PUT");
          json(405, { detail: "Use GET or PUT for notebook notes" });
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of req) {
          const buffer = Buffer.from(chunk);
          chunks.push(buffer);
          size += buffer.length;
          if (size > 1024 * 1024) {
            json(413, { detail: "Notes must be smaller than 1 MB" });
            return;
          }
        }
        let value;
        try {
          value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        } catch {
          json(400, { detail: "Invalid notebook JSON" });
          return;
        }
        if (
          !value ||
          typeof value.text !== "string" ||
          typeof value.revision !== "string"
        ) {
          json(400, { detail: "Notebook text and revision must be strings" });
          return;
        }
        json(200, await notebook.save(value.text, value.revision));
      };
      void handleNotebook().catch((error: Error & { status?: number }) => {
        json(error.status || 500, {
          detail: error.status
            ? error.message
            : "Could not access notebook storage. Check server storage permissions.",
        });
      });
      return;
    }
    const batchMatch =
      /^\/studio-api\/v1\/runs\/([a-f0-9]{24})\/gradcam-batch$/.exec(
        url.pathname,
      );
    if (batchMatch) {
      if (req.method !== "POST") {
        res.setHeader("Allow", "POST");
        json(405, { detail: "Use POST to prepare a Grad-CAM batch" });
        return;
      }
      const source = url.searchParams.get("source_csv");
      if (source === null) {
        json(400, { detail: "A source CSV is required" });
        return;
      }
      void reader
        .gradcamBatch(
          batchMatch[1],
          url.searchParams.get("artifact") || "",
          source,
          url.searchParams.get("confusion") || "",
          url.searchParams,
        )
        .then((batch) => json(200, batch))
        .catch((error: Error) => json(400, { detail: error.message }));
      return;
    }
    const runMatch = /^\/studio-api\/v1\/runs\/([a-f0-9]{24})$/.exec(
      url.pathname,
    );
    if (runMatch && req.method === "PATCH") {
      const update = async () => {
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 4096) {
            json(413, { detail: "Run name request is too large." });
            return;
          }
          chunks.push(Buffer.from(chunk));
        }
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        json(200, await reader.renameRun(runMatch[1], body?.name));
      };
      void update().catch((error: Error) =>
        json(400, { detail: error.message }),
      );
      return;
    }
    if (runMatch && req.method === "DELETE") {
      void reader
        .deleteRun(runMatch[1], async (directory) => {
          for (let offset = 0; ; offset += 100) {
            const base = process.env.TAMPER_API_URL || "http://127.0.0.1:7501";
            const response = await fetch(
              `${base.replace(/\/$/, "")}/api/v1/training-runs?limit=100&offset=${offset}`,
              {
                headers: req.headers.authorization
                  ? { Authorization: req.headers.authorization }
                  : {},
                signal: AbortSignal.timeout(10000),
              },
            );
            if (!response.ok)
              throw new Error(
                "Could not verify associated jobs. Run folder was kept.",
              );
            const page = await response.json();
            if (!Array.isArray(page.items) || !Number.isFinite(page.total))
              throw new Error(
                "Invalid job lookup response. Run folder was kept.",
              );
            for (const run of page.items) {
              if (!run.job_id) continue;
              for (const path of [run.output_dir, run.artifact_dir]) {
                if (
                  typeof path === "string" &&
                  (await realpath(path).catch(() =>
                    path.replace(/\/+$/, ""),
                  )) === directory
                )
                  throw new Error(
                    "This run has an associated job. Delete it through the jobs API.",
                  );
              }
            }
            if (offset + page.items.length >= page.total) break;
            if (!page.items.length)
              throw new Error("Incomplete job lookup. Run folder was kept.");
          }
        })
        .then((result) => json(200, result))
        .catch((error: Error) => json(400, { detail: error.message }));
      return;
    }
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      json(405, { detail: "Saved results are read-only" });
      return;
    }
    const handle = async () => {
      if (url.pathname === "/studio-api/v1/runs") {
        json(
          200,
          await reader.list(url.searchParams.get("kind") === "training"),
        );
        return;
      }
      if (url.pathname === "/studio-api/v1/checkpoints") {
        json(200, await reader.checkpoints());
        return;
      }
      const match =
        /^\/studio-api\/v1\/runs\/([a-f0-9]{24})(?:\/(table|leaderboard|download|distribution|score-distribution|epochs|performance|image))?$/.exec(
          url.pathname,
        );
      if (!match) {
        json(404, { detail: "Saved result endpoint not found" });
        return;
      }
      const [, id, action] = match;
      if (!action) {
        json(200, await reader.detail(id));
        return;
      }
      if (action === "distribution") {
        json(200, await reader.distribution(id));
        return;
      }
      if (action === "epochs") {
        json(200, await reader.epochs(id));
        return;
      }
      const artifact = url.searchParams.get("artifact") || "";
      if (action === "score-distribution") {
        json(200, await reader.scoreDistribution(id, artifact));
        return;
      }
      if (action === "performance") {
        json(200, await reader.performance(id, artifact, url.searchParams));
        return;
      }
      if (action === "leaderboard") {
        const controller = new AbortController();
        res.once("close", () => controller.abort());
        json(
          200,
          await reader.leaderboard(
            id,
            artifact,
            url.searchParams,
            controller.signal,
          ),
        );
        return;
      }
      if (action === "table") {
        json(200, await reader.table(id, artifact, url.searchParams));
        return;
      }
      if (action === "image") {
        const { path, contentType } = await reader.predictionImage(
          id,
          artifact,
          url.searchParams.get("index") || "",
        );
        res.writeHead(200, {
          "Content-Type": contentType,
          "Cache-Control": "private, max-age=60",
          "X-Content-Type-Options": "nosniff",
        });
        await pipeline(createReadStream(path), res);
        return;
      }
      const path = await reader.downloadPath(id, artifact);
      res.writeHead(200, {
        "Content-Type": path.endsWith(".gz")
          ? "application/gzip"
          : "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(basename(path))}`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      await pipeline(createReadStream(path), res);
    };
    void handle().catch((error: Error) => {
      if (res.headersSent) res.destroy();
      else
        json(400, { detail: `Could not read saved results: ${error.message}` });
    });
  };
}
