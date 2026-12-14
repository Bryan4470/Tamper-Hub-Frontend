import { api } from "@/api/client";
import type { HubProps } from "@/app/types";
import { useState, useEffect, useRef } from "react";
import { endpoints } from "@/api/endpoints";
import type {
  SavedTable,
  SavedCheckpointList,
  GradcamBatch,
} from "@/api/studioTypes";
import { SampleImage } from "@/components/data-display/SampleImage";
import { Field } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { useRemote } from "@/hooks/useRemote";
import { csvDisplayName } from "@/utils/csvDisplayName";
import { pct } from "@/utils/format";

const outcomes: Record<string, string> = {
  "": "All images",
  tp: "TP · Correct tamper",
  tn: "TN · Correct genuine",
  fp: "FP · False rejection",
  fn: "FN · Missed tamper",
  excluded: "Excluded / unavailable labels",
};
export function EpochImageViewer({
  go,
  runId,
  checkpoint,
  artifactId,
  csv,
  thresholds,
  initialCell,
  revision,
  onClose,
}: {
  go: HubProps["go"];
  runId: string;
  checkpoint: string;
  artifactId: string;
  csv: string;
  thresholds: Record<string, string>;
  initialCell: string;
  revision: number;
  onClose: () => void;
}) {
  const [preparing, setPreparing] = useState(false);
  const [batchError, setBatchError] = useState("");
  const viewer = useRef<HTMLElement>(null);
  useEffect(() => {
    viewer.current?.focus({ preventScroll: true });
  }, []);
  const [cell, setCell] = useState(initialCell);
  const [offset, setOffset] = useState(0);
  const [expanded, setExpanded] = useState<number | null>(null);
  const remote = useRemote<SavedTable>(
    endpoints.studio.csvImages(
      runId,
      artifactId,
      csv,
      cell,
      offset,
      thresholds,
    ),
    { items: [], columns: [], total: 0, unfiltered: 0, offset: 0, limit: 12 },
    revision,
    60000,
  );
  const catalog = useRemote<SavedCheckpointList>(
    endpoints.studio.checkpoints,
    { items: [] },
    revision,
    60000,
  );
  const savedCheckpoint = catalog.data.items.find(
    (item) =>
      item.run_id === runId &&
      item.name.replace(/\.(pth|pt)$/, "") ===
        checkpoint.replace(/\.(pth|pt)$/, ""),
  );
  return (
    <section
      className="epoch-image-viewer"
      aria-label="CSV image viewer"
      tabIndex={-1}
      ref={viewer}
    >
      <div className="form-actions">
        <h4>{csvDisplayName(csv)}</h4>
        <button type="button" className="secondary" onClick={onClose}>
          Close image viewer
        </button>
      </div>
      <Field label="Image outcome">
        <select
          disabled={preparing}
          value={cell}
          onChange={(event) => {
            setBatchError("");
            setCell(event.target.value);
            setOffset(0);
            setExpanded(null);
          }}
        >
          {Object.entries(outcomes).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <p className="muted">
        Run Grad-CAM for an image to review its settings and generate a heatmap.
        {!catalog.loading &&
          !savedCheckpoint &&
          " Select a checkpoint on the Grad-CAM page; this epoch's checkpoint is unavailable."}
      </p>
      <Notice error>{remote.error}</Notice>
      <Notice error>{batchError}</Notice>
      {remote.loading ? (
        <p role="status">Loading saved images…</p>
      ) : (
        <>
          <p>
            {remote.data.total} matching images · {outcomes[cell]}. Images are
            read from the server; outcomes use the selected thresholds.
          </p>
          <button
            type="button"
            disabled={
              preparing ||
              catalog.loading ||
              !!remote.error ||
              !remote.data.total
            }
            onClick={async () => {
              if (preparing) return;
              setPreparing(true);
              setBatchError("");
              try {
                const batch = await api<GradcamBatch>(
                  endpoints.studio.gradcamBatch(
                    runId,
                    artifactId,
                    csv,
                    cell,
                    thresholds,
                  ),
                  { method: "POST" },
                );
                go(
                  "gradcam",
                  JSON.stringify({
                    batch,
                    checkpoint_path: savedCheckpoint?.checkpoint_path,
                    config_path: savedCheckpoint?.config_path,
                    card_type: batch.card_type || undefined,
                    threshold: batch.threshold,
                    image_path: batch.input_path,
                  }),
                );
              } catch (error) {
                setBatchError((error as Error).message);
              } finally {
                setPreparing(false);
              }
            }}
          >
            {preparing
              ? "Preparing images…"
              : `Run Grad-CAM for all ${remote.data.total} matching images`}
          </button>
          <p className="muted">
            Includes all matching images across every page.
          </p>
          {!remote.data.total && !remote.error && (
            <p>No images match this CSV and outcome.</p>
          )}
          <div className="epoch-image-grid">
            {remote.data.items.map((row, index) => {
              const position = Number(row._row_index);
              const path = String(row.image_path || "");
              return (
                <article
                  key={`${position}:${index}`}
                  className={expanded === position ? "expanded" : ""}
                >
                  <button
                    type="button"
                    className="epoch-image-open"
                    aria-label={`Enlarge ${path.split("/").pop()}`}
                    onClick={() =>
                      setExpanded(expanded === position ? null : position)
                    }
                  >
                    <SampleImage
                      key={path}
                      path={endpoints.studio.predictionImage(
                        runId,
                        artifactId,
                        position,
                      )}
                      alt={path.split("/").pop() || "Saved image"}
                    />
                  </button>
                  <p title={path}>{path.split("/").pop()}</p>
                  <p>
                    {outcomes[String(row.confusion_cell)] ||
                      "Unavailable outcome"}
                  </p>
                  <small>
                    Label:{" "}
                    {String(
                      row.ground_truth ?? row.ground_truth_index ?? "N/A",
                    )}{" "}
                    · Prediction:{" "}
                    {String(row.prediction ?? row.prediction_index ?? "N/A")}
                  </small>
                  <small>
                    Tamper probability: {pct(row.prob_tampered)} · Threshold:{" "}
                    {row.threshold == null ? "N/A" : String(row.threshold)}
                  </small>
                  <button
                    type="button"
                    className="secondary"
                    disabled={!path.trim() || catalog.loading}
                    onClick={() =>
                      go(
                        "gradcam",
                        JSON.stringify({
                          image_path: path,
                          card_type: row.card_type || undefined,
                          checkpoint_path: savedCheckpoint?.checkpoint_path,
                          config_path: savedCheckpoint?.config_path,
                          threshold: row.threshold,
                        }),
                      )
                    }
                  >
                    Run Grad-CAM
                  </button>
                </article>
              );
            })}
          </div>
          <div className="form-actions">
            <button
              type="button"
              className="secondary"
              disabled={offset === 0}
              onClick={() => {
                setOffset(Math.max(0, offset - 12));
                setExpanded(null);
              }}
            >
              Previous images
            </button>
            <span>Page {Math.floor(offset / 12) + 1}</span>
            <button
              type="button"
              className="secondary"
              disabled={offset + 12 >= remote.data.total}
              onClick={() => {
                setOffset(offset + 12);
                setExpanded(null);
              }}
            >
              Next images
            </button>
          </div>
        </>
      )}
    </section>
  );
}
