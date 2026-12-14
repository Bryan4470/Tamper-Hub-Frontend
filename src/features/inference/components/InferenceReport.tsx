import { ReportGradcamButton } from "@/features/inference/components/ReportGradcamButton";
import { ReportMetadataBreakdown } from "@/features/inference/components/ReportMetadataBreakdown";
import { useId, useState } from "react";
import { api } from "@/api/client";
import { downloadFile } from "@/api/artifacts";
import { endpoints } from "@/api/endpoints";
import type {
  InferenceReportData,
  ReportSource,
} from "@/api/inferenceReportTypes";
import type { HubProps } from "@/app/types";
import { Table } from "@/components/data-display/Table";
import { Field } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { Notice } from "@/components/ui/Notice";
import { ReportEvaluation } from "@/features/inference/components/ReportEvaluation";
import { ReportPredictions } from "@/features/inference/components/ReportPredictions";
import { useRemote } from "@/hooks/useRemote";
import { pct } from "@/utils/format";

const tabs = [
  "Predictions",
  "Evaluation",
  "Error cases",
  "Metadata breakdown",
  "Per-CSV results",
  "Files & run details",
] as const;
export function InferenceReport({
  source,
  go,
  act,
  revision,
}: Pick<HubProps, "act" | "revision" | "go"> & { source: ReportSource }) {
  const [threshold, setThreshold] = useState<number>();
  const [draft, setDraft] = useState<string>();
  const [fraudDraft, setFraudDraft] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saveRevision, setSaveRevision] = useState(0);
  const report = useRemote<InferenceReportData | null>(
    endpoints.inferenceReport.detail({ ...source, threshold }),
    null,
    revision + saveRevision,
    30000,
  );
  const [tab, setTab] = useState<(typeof tabs)[number]>("Predictions");
  const [images, setImages] = useState<{
    outcome: string;
    csv?: string;
  } | null>(null);
  const tabId = useId();
  const data = report.data;
  const saved = data?.saved_threshold ?? undefined;
  const input = draft ?? (saved === undefined ? "" : String(saved));
  const previewSource = { ...source, threshold: threshold ?? saved };
  const save = async (value: number | null) => {
    setSaving(true);
    setSaveError("");
    try {
      await api(endpoints.inferenceReport.threshold(source), {
        method: "PATCH",
        body: JSON.stringify({ threshold: value }),
      });
      setThreshold(undefined);
      setDraft(undefined);
      setSaveRevision((previous) => previous + 1);
    } catch (error) {
      setSaveError((error as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const saveFraudType = async () => {
    if (!source.runId || fraudDraft === undefined) return;
    setSaving(true);
    setSaveError("");
    try {
      await api(endpoints.inference.fraudType(source.runId), {
        method: "PATCH",
        body: JSON.stringify({ fraud_type: fraudDraft || null }),
      });
      setFraudDraft(undefined);
      setSaveRevision((previous) => previous + 1);
    } catch (error) {
      setSaveError((error as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const controls = (
    <form
      className="form-actions report-threshold"
      onSubmit={(event) => {
        event.preventDefault();
        const submitter = (event.nativeEvent as SubmitEvent).submitter;
        if (submitter?.getAttribute("value") === "save")
          void save(Number(input));
        else setThreshold(Number(input));
      }}
    >
      <Field label="Tamper probability threshold">
        <input
          type="number"
          min="0"
          max="1"
          step="any"
          required
          placeholder="0 to 1"
          value={input}
          onChange={(event) => setDraft(event.target.value)}
        />
      </Field>
      <button
        type="submit"
        className="secondary"
        disabled={
          saving || input === "" || Number(input) === (threshold ?? saved)
        }
      >
        Apply threshold
      </button>
      <button
        type="submit"
        value="save"
        disabled={saving || input === "" || Number(input) === saved}
      >
        Save threshold
      </button>
      {saved !== undefined && (
        <button
          type="button"
          className="secondary"
          disabled={saving}
          onClick={() => void save(null)}
        >
          Restore inference thresholds
        </button>
      )}
      {threshold !== undefined && (
        <button
          type="button"
          className="secondary"
          onClick={() => {
            setThreshold(undefined);
            setDraft(undefined);
          }}
        >
          Restore saved thresholds
        </button>
      )}
    </form>
  );
  if (!data)
    return (
      <>
        {threshold !== undefined && controls}
        <Notice error>{saveError || report.error}</Notice>
        {report.loading && <p role="status">Loading saved report…</p>}
      </>
    );
  return (
    <section aria-label="Full inference report">
      {images && (
        <Modal
          title={`${images.outcome.toUpperCase()} images${images.csv !== undefined ? ` — ${images.csv}` : ""}`}
          onClose={() => setImages(null)}
        >
          <ReportPredictions
            source={previewSource}
            go={go}
            provenance={data.provenance}
            initialOutcome={images.outcome}
            csv={images.csv}
            gallery
          />
        </Modal>
      )}
      <Notice error>{saveError || report.error}</Notice>
      {controls}
      {source.runId && (
        <div className="form-actions">
          <Field label="Fraud type for unlabeled predictions">
            <select
              value={fraudDraft ?? data.fraud_type ?? ""}
              disabled={saving}
              onChange={(event) => setFraudDraft(event.target.value)}
            >
              <option value="">Unspecified</option>
              <option value="genuine">genuine</option>
              <option value="tamper">tamper</option>
            </select>
          </Field>
          <button
            type="button"
            className="secondary"
            disabled={
              saving ||
              fraudDraft === undefined ||
              fraudDraft === (data.fraud_type ?? "")
            }
            onClick={() => void saveFraudType()}
          >
            Save fraud type
          </button>
        </div>
      )}
      {previewSource.threshold !== undefined && (
        <p role="status">
          {threshold !== undefined ? "Preview at" : "Saved threshold"}{" "}
          {previewSource.threshold} for all card types. Scores at or above this
          threshold count as tampered. Downloads contain the original results.
        </p>
      )}
      <div className="notice" aria-label="Report summary">
        <strong>
          Summary: {data.summary.genuine} genuine, {data.summary.tampered}{" "}
          tampered ({data.summary.total} total)
        </strong>
        <p>
          {data.metrics.num_samples
            ? `Accuracy: ${pct(data.metrics.accuracy)} · Missed tampering: ${data.metrics.fn} · False alarms: ${data.metrics.fp}`
            : "No ground-truth evaluation available."}
        </p>
        {data.summary.failed > 0 && (
          <p>{data.summary.failed} processing failures, included in total.</p>
        )}
      </div>
      {data.provenance?.model && (
        <p className="result-path">
          <strong>Checkpoint:</strong> {data.provenance.model}
        </p>
      )}
      {data.provenance?.config && (
        <p className="result-path">
          <strong>Configuration:</strong> {data.provenance.config}
        </p>
      )}
      {(previewSource.threshold !== undefined ||
        data.provenance?.["thresholds by card_type"]) && (
        <p className="result-path">
          <strong>Applied thresholds:</strong>{" "}
          {previewSource.threshold !== undefined
            ? `${previewSource.threshold} (all card types)`
            : data.provenance?.["thresholds by card_type"]}
        </p>
      )}
      {(data.fraud_type ||
        ["genuine", "tamper"].includes(
          data.provenance?.default_label ?? "",
        )) && (
        <p className="result-path">
          <strong>Fraud type:</strong>{" "}
          {data.fraud_type || data.provenance?.default_label}
        </p>
      )}
      <p className="result-path">{data.directory}</p>
      <div className="form-actions">
        <button
          className="primary"
          onClick={() =>
            act(
              () =>
                downloadFile(
                  endpoints.inferenceReport.archive(source),
                  `${data.directory.split("/").pop()}.zip`,
                ),
              "Results downloaded.",
            )
          }
        >
          Download all results (.zip)
        </button>
        <button
          className="secondary"
          onClick={() =>
            act(
              () => navigator.clipboard.writeText(data.directory),
              "Output folder path copied.",
            )
          }
        >
          Copy output folder path
        </button>
      </div>
      {data.warnings.map((warning) => (
        <Notice error key={warning}>
          {warning}
        </Notice>
      ))}
      {!data.full_results && (
        <Notice>
          Predictions are saved. Enable “Save full results” before a new run to
          also export evaluation reports and error images.
        </Notice>
      )}
      <div
        className="report-tabs"
        role="tablist"
        aria-label="Inference report sections"
      >
        {tabs.map((name, index) => (
          <button
            key={name}
            type="button"
            role="tab"
            id={`${tabId}-${index}`}
            aria-controls={`${tabId}-panel`}
            tabIndex={tab === name ? 0 : -1}
            aria-selected={tab === name}
            onClick={() => setTab(name)}
            onKeyDown={(event) => {
              const next =
                event.key === "ArrowRight"
                  ? (index + 1) % tabs.length
                  : event.key === "ArrowLeft"
                    ? (index + tabs.length - 1) % tabs.length
                    : event.key === "Home"
                      ? 0
                      : event.key === "End"
                        ? tabs.length - 1
                        : -1;
              if (next >= 0) {
                event.preventDefault();
                setTab(tabs[next]);
                document.getElementById(`${tabId}-${next}`)?.focus();
              }
            }}
          >
            {name}
            {name === "Error cases"
              ? ` (${data.error_counts.fp + data.error_counts.fn})`
              : ""}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`${tabId}-panel`}
        aria-labelledby={`${tabId}-${tabs.indexOf(tab)}`}
      >
        {(tab === "Predictions" || tab === "Error cases") && (
          <ReportPredictions
            key={tab}
            source={previewSource}
            go={go}
            provenance={data.provenance}
            errors={tab === "Error cases"}
          />
        )}
        {tab === "Metadata breakdown" && (
          <ReportMetadataBreakdown
            source={previewSource}
            go={go}
            provenance={data.provenance}
            revision={revision}
          />
        )}
        {tab === "Evaluation" && (
          <ReportEvaluation
            report={data}
            onOpenImages={(outcome) => setImages({ outcome })}
          />
        )}
        {tab === "Per-CSV results" &&
          (data.per_csv.length ? (
            <Table
              rows={data.per_csv}
              columns={[
                { key: "csv", label: "Input CSV" },
                ...["num_samples", "fp", "fn", "tp", "tn"].map((key) => ({
                  key,
                  label:
                    key === "num_samples" ? "Evaluated" : key.toUpperCase(),
                  render: (row: Record<string, string | number | null>) => (
                    <button
                      type="button"
                      className="text-button"
                      disabled={!Number(row[key])}
                      aria-label={`View ${key === "num_samples" ? "EVALUATED" : key.toUpperCase()} images for ${row.csv}`}
                      onClick={() =>
                        setImages({
                          outcome: key === "num_samples" ? "evaluated" : key,
                          csv: String(row.csv ?? ""),
                        })
                      }
                    >
                      {row[key] ?? "N/A"}
                    </button>
                  ),
                })),
                ...[
                  ["accuracy", "Accuracy"],
                  ["precision", "Precision"],
                  ["recall", "Recall"],
                  ["f1_score", "F1"],
                  ["auc_roc", "AUC"],
                  ["far", "FAR"],
                  ["frr", "FRR"],
                ].map(([key, label]) => ({
                  key,
                  label,
                  render: (row: Record<string, unknown>) => pct(row[key]),
                })),
                {
                  key: "gradcam",
                  label: "Grad-CAM",
                  render: (row) => (
                    <ReportGradcamButton
                      path={endpoints.inferenceReport.gradcamBatch(
                        previewSource,
                        "",
                        "",
                        String(row.csv ?? ""),
                      )}
                      go={go}
                      provenance={data.provenance}
                      label={`Run Grad-CAM for ${row.csv}`}
                    />
                  ),
                },
              ]}
            />
          ) : (
            <Notice>
              No per-CSV report was saved. It is available for CSV, CSV-folder,
              and batch-YAML inputs when full results are enabled.
            </Notice>
          ))}
        {tab === "Files & run details" && (
          <>
            <Table
              rows={data.files}
              columns={[
                { key: "name", label: "File" },
                { key: "size_bytes", label: "Bytes" },
                {
                  key: "download",
                  label: "Download",
                  render: (row) => (
                    <button
                      className="text-button"
                      onClick={() =>
                        act(
                          () =>
                            downloadFile(
                              endpoints.inferenceReport.file(source, row.name),
                              row.name.split("/").pop(),
                            ),
                          "File downloaded.",
                        )
                      }
                    >
                      Download {row.name}
                    </button>
                  ),
                },
              ]}
            />
            <h3>Run details</h3>
            <pre className="report-run-info">
              {data.run_info || "No run_info.txt was saved for this run."}
            </pre>
          </>
        )}
      </div>
    </section>
  );
}
