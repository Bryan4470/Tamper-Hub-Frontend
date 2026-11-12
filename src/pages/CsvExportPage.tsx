import { useEffect, useState } from "react";
import { api } from "@/api/client";
import { endpoints } from "@/api/endpoints";
import type {
  CollectionListing,
  CollectionExportResult,
} from "@/api/collectionExportTypes";
import { Card } from "@/components/ui/Card";
import { Notice } from "@/components/ui/Notice";

export function CsvExportPage() {
  const [data, setData] = useState<CollectionListing>();
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [destination, setDestination] = useState("");
  const [saveBesideSource, setSaveBesideSource] = useState(true);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [results, setResults] = useState<CollectionExportResult[]>([]);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    api<CollectionListing>(endpoints.collectionExport)
      .then((value) => {
        if (!cancelled) setData(value);
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [revision]);
  const available =
    data?.items.filter((item) => item.image_count > 0 && !item.error) || [];
  const chosen = available.filter((item) => selected[item.name]);
  const overlapping = chosen.some((item) =>
    chosen.some(
      (other) =>
        other.name !== item.name && item.name.startsWith(`${other.name}/`),
    ),
  );
  const ready =
    chosen.length > 0 &&
    !overlapping &&
    chosen.every((item) => labels[item.name]) &&
    (saveBesideSource ||
      (destination || data?.destination || "").startsWith("/"));
  const topLevel = available.filter(
    (item) =>
      !available.some((other) => item.name.startsWith(`${other.name}/`)),
  );
  async function exportCsv() {
    setBusy(true);
    setError("");
    setResults([]);
    try {
      const value = await api<{ results: CollectionExportResult[] }>(
        endpoints.collectionExport,
        {
          method: "POST",
          body: JSON.stringify({
            destination: saveBesideSource
              ? "source"
              : destination || data?.destination,
            folders: chosen.map((item) => ({
              name: item.name,
              fraud_type: labels[item.name],
            })),
          }),
        },
      );
      setResults(value.results);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="stack">
      <Notice error>{error}</Notice>
      <Card
        title="Data collection folders"
        subtitle="Select mykadfront or mykadback folders and choose a fraud type. Images are automatically read from each selected folder’s crop subfolder. Each selection produces its own CSV."
        action={
          <button
            disabled={busy || loading}
            onClick={() => setRevision((n) => n + 1)}
          >
            Refresh folders
          </button>
        }
      >
        {data && (
          <p className="muted">
            Source: <code>{data.source}</code>
          </p>
        )}
        {loading ? (
          <p role="status">Loading collection folders…</p>
        ) : (
          data && (
            <>
              {data.items.length === 0 ? (
                <p>No collection folders found.</p>
              ) : (
                <div className="table-wrap">
                  <label>
                    Find a folder
                    <input
                      type="search"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder="Search collection or card folder"
                    />
                  </label>
                  <table>
                    <thead>
                      <tr>
                        <th>
                          <input
                            type="checkbox"
                            aria-label="Select all available folders"
                            disabled={busy || !available.length}
                            checked={
                              available.length > 0 &&
                              topLevel.every((item) => selected[item.name])
                            }
                            onChange={(e) =>
                              setSelected(
                                Object.fromEntries(
                                  topLevel.map((item) => [
                                    item.name,
                                    e.target.checked,
                                  ]),
                                ),
                              )
                            }
                          />
                        </th>
                        <th>Folder</th>
                        <th>Card sides / crops</th>
                        <th>Total images</th>
                        <th>Fraud type</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.items
                        .filter((item) =>
                          item.name.toLowerCase().includes(query.toLowerCase()),
                        )
                        .map((item) => (
                          <tr key={item.name}>
                            <td>
                              <input
                                type="checkbox"
                                aria-label={`Select ${item.name}`}
                                disabled={
                                  busy || !item.image_count || !!item.error
                                }
                                checked={!!selected[item.name]}
                                onChange={(e) =>
                                  setSelected({
                                    ...selected,
                                    [item.name]: e.target.checked,
                                  })
                                }
                              />
                            </td>
                            <td>
                              {item.name}
                              {item.error && <p role="alert">{item.error}</p>}
                            </td>
                            <td>
                              {Object.entries(item.counts)
                                .map(([side, count]) => `${side}: ${count}`)
                                .join(" · ") || "No crop folders"}
                            </td>
                            <td>{item.image_count}</td>
                            <td>
                              <select
                                aria-label={`Fraud type for ${item.name}`}
                                disabled={
                                  busy || !item.image_count || !!item.error
                                }
                                value={labels[item.name] || ""}
                                onChange={(e) =>
                                  setLabels({
                                    ...labels,
                                    [item.name]: e.target.value,
                                  })
                                }
                              >
                                <option value="">Choose fraud type</option>
                                <option value="genuine">genuine</option>
                                <option value="tamper">tamper</option>
                              </select>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p>
                {chosen.length} folders selected ·{" "}
                {chosen.reduce((sum, item) => sum + item.image_count, 0)} images
              </p>
              <label>
                Save location
                <select
                  disabled={busy}
                  value={saveBesideSource ? "source" : "custom"}
                  onChange={(event) =>
                    setSaveBesideSource(event.target.value === "source")
                  }
                >
                  <option value="source">
                    In parent collection folder (above card type)
                  </option>
                  <option value="custom">Choose destination folder</option>
                </select>
              </label>
              {!saveBesideSource && (
                <label>
                  Destination folder
                  <input
                    disabled={busy}
                    value={destination || data.destination}
                    onChange={(event) => setDestination(event.target.value)}
                    placeholder="Absolute server folder path"
                  />
                </label>
              )}
              {overlapping && (
                <Notice error>
                  Select a parent folder or its subfolders, not both.
                </Notice>
              )}
              <p className="muted">
                Each CSV contains full image_path, fraud_type, and card_type
                inferred from the card subfolder. Only images inside card crop
                folders are included. Filenames include the collection path and
                card type, for example
                v1_mykad26_tamper_islam_crop_mykadfront.csv. Re-exporting
                replaces the existing CSV for that folder.
              </p>
              {chosen.some((item) => !labels[item.name]) && (
                <p role="status">
                  Choose a fraud type for every selected folder.
                </p>
              )}
              <button
                className="primary"
                disabled={!ready || busy}
                onClick={() => void exportCsv()}
              >
                {busy ? "Exporting…" : "Export selected folders"}
              </button>
            </>
          )
        )}
      </Card>
      {results.length > 0 && (
        <Card title="Export results">
          <div role="status">
            {results.filter((item) => !item.error).length} exported ·{" "}
            {results.filter((item) => item.error).length} failed
          </div>
          <ul>
            {results.map((item) => (
              <li key={item.path || item.name}>
                {item.error ? (
                  `${item.name}: ${item.error}`
                ) : (
                  <>
                    {item.name}: {item.row_count} rows ({item.fraud_type}) —{" "}
                    <code>{item.path}</code>
                  </>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
