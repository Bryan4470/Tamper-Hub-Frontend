import type { ReportPrediction } from "@/api/inferenceReportTypes";

export function CaptureDetails({ row }: { row: ReportPrediction }) {
  const metadata = row.capture_metadata;
  return (
    <details className="capture-details">
      <summary>Capture details</summary>
      <dl>
        <dt>Capture device</dt>
        <dd>{metadata?.device || "Unknown"}</dd>
        <dt>Lighting</dt>
        <dd>{metadata?.lighting || "Unknown"}</dd>
        <dt>Platform / channel</dt>
        <dd>{metadata?.platform || "Unknown"}</dd>
      </dl>
      <p className="result-path">{row.image_path}</p>
      {metadata &&
        Object.entries(metadata.sources).map(([field, source]) => (
          <p className="result-path" key={field}>
            <small>
              {field} source: {source}
            </small>
          </p>
        ))}
      {!metadata && (
        <small>
          Capture metadata is unavailable. The API may need updating.
        </small>
      )}
    </details>
  );
}
