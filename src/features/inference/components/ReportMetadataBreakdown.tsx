import { useState } from "react";
import { endpoints } from "@/api/endpoints";
import type {
  MetadataBreakdown,
  MetadataField,
  MetadataFilter,
  MetadataGroup,
  ReportSource,
} from "@/api/inferenceReportTypes";
import type { HubProps } from "@/app/types";
import { Field } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { Modal } from "@/components/ui/Modal";
import { ReportPredictions } from "@/features/inference/components/ReportPredictions";
import { useRemote } from "@/hooks/useRemote";
import { pct } from "@/utils/format";

const dimensions: Record<MetadataField, string> = {
  device: "Capture device",
  lighting: "Lighting",
  platform: "Platform / channel",
};
const counts = [
  ["total", "Total images", ""],
  ["evaluated", "Evaluated", "evaluated"],
  ["fp", "False alarms", "fp"],
  ["fn", "Missed tampering", "fn"],
  ["errors", "Total errors", "errors"],
  ["failed", "Processing failures", "failed"],
  ["unlabeled", "Unlabeled", "unlabeled"],
] as const;

export function ReportMetadataBreakdown({
  source,
  go,
  provenance,
  revision,
}: {
  source: ReportSource;
  go: HubProps["go"];
  provenance?: Record<string, string>;
  revision: number;
}) {
  const report = useRemote<MetadataBreakdown | null>(
    endpoints.inferenceReport.metadata(source),
    null,
    revision,
    30000,
  );
  const [field, setField] = useState<MetadataField>("lighting");
  const [images, setImages] = useState<{
    metadata: MetadataFilter;
    outcome: string;
    label: string;
  } | null>(null);
  function open(group: MetadataGroup, outcome: string, label: string) {
    setImages({ metadata: { field, value: group.value }, outcome, label });
  }
  return (
    <section aria-label="Metadata breakdown">
      <h3>Errors by capture conditions</h3>
      <p>
        Error rate = false alarms plus missed tampering, divided by evaluated
        images. Processing failures and unlabeled images are excluded. Missing
        capture details appear as Unknown.
      </p>
      <p>
        Web SDK and App describe the capture channel; an SDK without a known
        channel is shown separately.
      </p>
      <Field label="Group results by">
        <select
          value={field}
          onChange={(event) => setField(event.target.value as MetadataField)}
        >
          {Object.entries(dimensions).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      {report.error && (
        <Notice error>
          Could not load capture breakdown: {report.error}. Check that the API
          includes the capture metadata update.
        </Notice>
      )}
      {report.loading && !report.data && (
        <p role="status">Reading capture metadata for the entire run…</p>
      )}
      {report.data && (
        <>
          <p>
            {report.data.total} images across the entire run. Select a count to
            inspect its images.
          </p>
          {!report.data.total ? (
            <Notice>No predictions are available for this run.</Notice>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{dimensions[field]}</th>
                    {counts.map(([key, label]) => (
                      <th key={key}>{label}</th>
                    ))}
                    <th>Error rate</th>
                  </tr>
                </thead>
                <tbody>
                  {report.data.groups[field].map((group) => (
                    <tr key={group.value}>
                      <th scope="row">{group.value}</th>
                      {counts.map(([key, label, outcome]) => (
                        <td key={key}>
                          <button
                            type="button"
                            className="text-button"
                            disabled={!group[key]}
                            aria-label={`${label} for ${group.value}: ${group[key]}`}
                            onClick={() => open(group, outcome, label)}
                          >
                            {group[key]}
                          </button>
                        </td>
                      ))}
                      <td>{pct(group.error_rate)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      {images && (
        <Modal
          title={`${images.label} — ${images.metadata.value}`}
          onClose={() => setImages(null)}
        >
          <ReportPredictions
            source={source}
            go={go}
            provenance={provenance}
            initialOutcome={images.outcome}
            metadata={images.metadata}
            gallery
          />
        </Modal>
      )}
    </section>
  );
}
