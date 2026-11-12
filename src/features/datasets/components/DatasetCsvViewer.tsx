import { DatasetCsvImage } from "@/features/datasets/components/DatasetCsvImage";
import { useState } from "react";
import { endpoints } from "@/api/endpoints";
import { SampleImage } from "@/components/data-display/SampleImage";
import { Modal } from "@/components/ui/Modal";
import { Notice } from "@/components/ui/Notice";
import { useRemote } from "@/hooks/useRemote";

const empty = {
  items: [] as { index: number; values: Record<string, string> }[],
  total: 0,
};

export function DatasetCsvViewer({
  path,
  onClose,
}: {
  path: string;
  onClose: () => void;
}) {
  const [view, setView] = useState<"paths" | "images">("paths");
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<{
    index: number;
    path: string;
  } | null>(null);
  const { data, error, loading } = useRemote(
    endpoints.datasetCsv(path, offset),
    empty,
    0,
    300000,
  );
  return (
    <Modal title="CSV images" onClose={onClose}>
      <p style={{ overflowWrap: "anywhere" }}>{path}</p>
      <div className="pagination" role="group" aria-label="CSV view">
        <button
          type="button"
          aria-pressed={view === "paths"}
          onClick={() => {
            setView("paths");
            setSelected(null);
          }}
        >
          View paths
        </button>
        <button
          type="button"
          aria-pressed={view === "images"}
          onClick={() => {
            setView("images");
            setSelected(null);
          }}
        >
          View images
        </button>
      </div>
      {view === "images" && (
        <p>
          Images load as they become visible, 12 rows per page. Click an image
          to enlarge it.
        </p>
      )}
      <Notice error>{error}</Notice>
      {loading ? (
        <p role="status">Reading CSV…</p>
      ) : !error && !data.total ? (
        <p>This CSV contains no rows.</p>
      ) : null}
      {selected && (
        <section aria-label="Selected image">
          <p style={{ overflowWrap: "anywhere" }}>{selected.path}</p>
          <div className="dataset-csv-image">
            <SampleImage
              key={selected.index}
              path={endpoints.datasetCsv(path, 0, selected.index)}
              alt={selected.path}
            />
          </div>
        </section>
      )}
      {view === "images" ? (
        <div className="dataset-csv-gallery" aria-label="CSV image gallery">
          {data.items.map(({ index, values }) => (
            <div className="dataset-csv-tile" key={`${path}:${index}`}>
              {values.image_path ? (
                <button
                  type="button"
                  className="text-button"
                  aria-label={`View image ${index + 1}`}
                  onClick={() =>
                    setSelected({ index, path: values.image_path })
                  }
                >
                  <DatasetCsvImage
                    path={endpoints.datasetCsv(path, 0, index)}
                    alt={values.image_path}
                  />
                </button>
              ) : (
                <div className="dataset-csv-thumbnail">No image_path</div>
              )}
              <small>
                {index + 1}. {values.image_path || "No image_path"}
              </small>
              <span>
                {[values.fraud_type, values.card_type]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Row</th>
                <th>Image path</th>
                <th>Labels</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map(({ index, values }) => (
                <tr key={index}>
                  <td>{index + 1}</td>
                  <td>
                    {values.image_path ? (
                      <button
                        type="button"
                        className="text-button"
                        style={{ overflowWrap: "anywhere" }}
                        onClick={() =>
                          setSelected({ index, path: values.image_path })
                        }
                      >
                        {values.image_path}
                      </button>
                    ) : (
                      "No image_path"
                    )}
                  </td>
                  <td>
                    {[values.fraud_type, values.card_type]
                      .filter(Boolean)
                      .join(" · ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="pagination">
        <span>
          {data.total ? offset + 1 : 0}–{Math.min(offset + 12, data.total)} of{" "}
          {data.total}
        </span>
        <button
          type="button"
          disabled={loading || offset === 0}
          onClick={() => {
            setOffset(offset - 12);
            setSelected(null);
          }}
        >
          Previous
        </button>
        <button
          type="button"
          disabled={loading || offset + 12 >= data.total}
          onClick={() => {
            setOffset(offset + 12);
            setSelected(null);
          }}
        >
          Next
        </button>
      </div>
    </Modal>
  );
}
