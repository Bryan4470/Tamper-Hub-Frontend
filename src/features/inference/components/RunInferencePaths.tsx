import { InferenceCheckpointFields } from "@/features/inference/components/InferenceCheckpointFields";
import { useInferenceCheckpoint } from "@/hooks/useInferenceCheckpoint";
import { ThresholdOverrideField } from "@/features/inference/components/ThresholdOverrideField";
import { DeviceSelect } from "@/components/forms/DeviceSelect";
import { useRef, useState } from "react";
import { api } from "@/api/client";
import { endpoints } from "@/api/endpoints";
import type { HubProps } from "@/app/types";
import { Field } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import {
  inputTypes,
  type InputType,
} from "@/features/inference/utils/inputPaths";
import {
  cardLabels,
  inferenceName,
} from "@/features/inference/utils/runDescription";
import type { useInferencePaths } from "@/hooks/useInferencePaths";
import { requestId } from "@/utils/requestId";

export function RunInferencePaths({
  library,
  revision,
  gpus,
  models,
  onOpen,
}: Pick<HubProps, "revision" | "gpus" | "models"> & {
  library: ReturnType<typeof useInferencePaths>;
  onOpen: (id: string) => void;
}) {
  const [device, setDevice] = useState("cpu");
  const [adding, setAdding] = useState(false);
  const [type, setType] = useState<InputType>("csv_dir");
  const [pathCrop, setPathCrop] = useState(false);
  const [pathLabel, setPathLabel] = useState("");
  const [pathCard, setPathCard] = useState("mykadfront");
  const [path, setPath] = useState("");
  const [card, setCard] = useState("mykadfront");
  const [selected, setSelected] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [outcomes, setOutcomes] = useState<
    { path: string; run?: string; error?: string }[]
  >([]);
  const pendingKeys = useRef(new Map<string, string>());
  const chosen = library.items.filter(
    (item) => item.id && selected.includes(item.id),
  );
  const selection = useInferenceCheckpoint(models, revision, card);
  const threshold = selection.thresholdValue;
  const validThreshold =
    threshold === null || (threshold >= 0 && threshold <= 1);
  const busy = running || library.busy;

  async function edit(work: () => Promise<void>) {
    setError("");
    try {
      await work();
    } catch (cause) {
      setError((cause as Error).message);
    }
  }
  async function runSelected() {
    if (!selection.ready || !validThreshold || running || !chosen.length)
      return;
    setRunning(true);
    setOutcomes((previous) => previous.filter((item) => !item.error));
    try {
      for (const item of chosen) {
        const runCard = item.cardType ?? card;
        const body = {
          ...selection.model,
          threshold,
          name: inferenceName(item.path, selection.name, runCard, item.type),
          input_type: item.type,
          input_path: item.path,
          card_type: runCard,
          crop: item.crop ?? false,
          default_label: item.defaultLabel || null,
          device,
          save_full_results: true,
        };
        const fingerprint = JSON.stringify(body);
        const key = pendingKeys.current.get(fingerprint) ?? requestId();
        pendingKeys.current.set(fingerprint, key);
        try {
          const result = await api<{ resource_id: string }>(
            endpoints.inference.direct,
            {
              method: "POST",
              headers: { "Idempotency-Key": key },
              body: JSON.stringify(body),
            },
          );
          pendingKeys.current.delete(fingerprint);
          setOutcomes((previous) => [
            ...previous,
            { path: item.path, run: result.resource_id },
          ]);
          setSelected((previous) => previous.filter((id) => id !== item.id));
        } catch (cause) {
          setOutcomes((previous) => [
            ...previous,
            { path: item.path, error: (cause as Error).message },
          ]);
        }
      }
    } finally {
      setRunning(false);
    }
  }
  return (
    <section aria-label="Saved inference paths">
      <div className="form-actions">
        <h3>Saved inference paths</h3>
        <button
          className="secondary"
          disabled={busy}
          onClick={() => setAdding(!adding)}
        >
          {adding ? "Cancel" : "Add path"}
        </button>
      </div>
      <p className="muted">
        Select files or folders to queue one inference run per path.
      </p>
      {adding && (
        <form
          className="inner-details"
          onSubmit={(event) => {
            event.preventDefault();
            void edit(async () => {
              await library.save(type, path.trim(), {
                cardType: pathCard,
                crop: pathCrop,
                defaultLabel: pathLabel,
              });
              setPath("");
              setAdding(false);
            });
          }}
        >
          <div className="form-grid">
            <Field label="Input type">
              <select
                value={type}
                onChange={(event) => setType(event.target.value as InputType)}
              >
                {Object.entries(inputTypes).map(([value, info]) => (
                  <option key={value} value={value}>
                    {info.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="Saved card type"
              hint="Default for images and CSV rows without a card type."
            >
              <select
                value={pathCard}
                onChange={(event) => setPathCard(event.target.value)}
              >
                {Object.entries(cardLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Known label (optional)">
              <select
                value={pathLabel}
                onChange={(event) => setPathLabel(event.target.value)}
              >
                <option value="">Unknown / use CSV labels</option>
                <option value="genuine">Genuine</option>
                <option value="tamper">Tampered</option>
              </select>
            </Field>
            <label className="check-field">
              <input
                type="checkbox"
                checked={pathCrop}
                onChange={(event) => setPathCrop(event.target.checked)}
              />
              Crop cards before prediction
            </label>
            <Field label="Server path" hint={inputTypes[type].hint}>
              <input
                required
                value={path}
                placeholder={inputTypes[type].placeholder}
                onChange={(event) => setPath(event.target.value)}
              />
            </Field>
          </div>
          <button
            disabled={
              busy ||
              library.loading ||
              !path.trim() ||
              library.items.some(
                (item) =>
                  item.id && item.type === type && item.path === path.trim(),
              )
            }
          >
            Save path
          </button>
        </form>
      )}
      <div className="form-grid">
        <InferenceCheckpointFields {...selection.fields} />
        <DeviceSelect value={device} onChange={setDevice} gpus={gpus} />
        <Field
          label="Fallback card type"
          hint="Used for older saved paths that have no card type of their own."
        >
          <select
            value={card}
            disabled={running}
            onChange={(event) => setCard(event.target.value)}
          >
            {Object.entries(cardLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <ThresholdOverrideField
          key={selection.thresholdSource}
          {...selection.thresholdProps}
        />
      </div>
      <Notice error>{error || library.error}</Notice>
      {library.loading && <p role="status">Reading saved paths…</p>}
      {!library.loading && !library.items.length && !library.error && (
        <p>Add a server path to run inference.</p>
      )}
      {library.items.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Select</th>
                <th>Input type</th>
                <th>Server path</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {library.items.map((item) => (
                <tr key={item.id ?? JSON.stringify([item.type, item.path])}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Select ${item.path}`}
                      disabled={busy || !item.id}
                      checked={!!item.id && selected.includes(item.id)}
                      onChange={(event) => {
                        const id = item.id;
                        if (id)
                          setSelected(
                            event.target.checked
                              ? [...selected, id]
                              : selected.filter((value) => value !== id),
                          );
                      }}
                    />
                  </td>
                  <td>
                    {inputTypes[item.type].label}
                    {item.cardType && ` · ${cardLabels[item.cardType]}`}
                  </td>
                  <td className="result-path">{item.path}</td>
                  <td>
                    {!item.id && (
                      <button
                        className="secondary"
                        disabled={busy}
                        onClick={() =>
                          void edit(() =>
                            library.save(item.type, item.path, {
                              ...item,
                              cardType: item.cardType ?? card,
                            }),
                          )
                        }
                      >
                        Save on server
                      </button>
                    )}
                    <button
                      className="text-button"
                      disabled={busy}
                      aria-label={`Delete ${item.path}`}
                      onClick={() => {
                        if (
                          window.confirm(
                            `Delete the saved entry for ${item.path}? The source files stay on disk.`,
                          )
                        )
                          void edit(() => library.remove(item));
                      }}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="form-actions">
        <button
          disabled={
            busy ||
            library.loading ||
            !!library.error ||
            !selection.ready ||
            !validThreshold ||
            !chosen.length
          }
          onClick={() => void runSelected()}
        >
          {running
            ? "Queuing inference…"
            : `Run inference on ${chosen.length} ${chosen.length === 1 ? "path" : "paths"}`}
        </button>
      </div>
      {outcomes.map((item, index) => (
        <Notice key={index} error={!!item.error}>
          {item.path} ·{" "}
          {item.error || (
            <button
              className="text-button"
              onClick={() => item.run && onOpen(item.run)}
            >
              Open inference run
            </button>
          )}
        </Notice>
      ))}
    </section>
  );
}
