import { InferenceCheckpointFields } from "@/features/inference/components/InferenceCheckpointFields";
import { useInferenceCheckpoint } from "@/hooks/useInferenceCheckpoint";
import { InferenceUploadInput } from "@/features/inference/components/InferenceUploadInput";
import { requestId } from "@/utils/requestId";
import { useState } from "react";
import type { FormEvent } from "react";
import { api, submit } from "@/api/client";
import type { useInferencePaths } from "@/hooks/useInferencePaths";
import {
  inputTypes,
  type InputType,
} from "@/features/inference/utils/inputPaths";
import { endpoints } from "@/api/endpoints";
import type { HubProps } from "@/app/types";
import { DeviceSelect } from "@/components/forms/DeviceSelect";
import { BusyButton } from "@/components/ui/BusyButton";
import { Card } from "@/components/ui/Card";
import { Field } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { useRemote } from "@/hooks/useRemote";
import { ThresholdOverrideField } from "@/features/inference/components/ThresholdOverrideField";

import { inferenceName } from "@/features/inference/utils/runDescription";

export function DirectInferenceForm(
  props: Pick<HubProps, "models" | "gpus" | "busy" | "act" | "revision"> & {
    library: ReturnType<typeof useInferencePaths>;
    initialModel: string;
    onCreated: (id: string) => void;
  },
) {
  const [inputSource, setInputSource] = useState("server");
  const [uploadFiles, setUploadFiles] = useState<File[]>([]);
  const [inputType, setInputType] = useState<InputType>("directory");
  const [inputPath, setInputPath] = useState("");
  const library = props.library;
  const savedInputs = library.items;
  const selectedInput = savedInputs.findIndex(
    (item) => item.type === inputType && item.path === inputPath.trim(),
  );
  const [card, setCard] = useState("mykadfront");
  const [crop, setCrop] = useState(false);
  const [device, setDevice] = useState("cpu");
  const [batchSize, setBatchSize] = useState(32);
  const [label, setLabel] = useState("");
  const [output, setOutput] = useState("inference_out.csv");
  const [saveFull, setSaveFull] = useState(true);
  const [outputRoot, setOutputRoot] = useState<string | null>(null);
  const [outputPrefix, setOutputPrefix] = useState("results");
  const outputSettings = useRemote<{ results_root?: string }>(
    endpoints.inferenceReport.options,
    {},
    0,
    60000,
  );
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const selection = useInferenceCheckpoint(
    props.models,
    props.revision,
    card,
    props.initialModel,
  );
  const generatedName = inferenceName(
    inputSource === "server"
      ? inputPath
      : uploadFiles[0]?.webkitRelativePath.split("/")[0] ||
          uploadFiles[0]?.name ||
          "Uploaded images",
    selection.name,
    card,
    inputSource === "server" ? inputType : undefined,
  );

  const item = savedInputs[selectedInput];
  const optionsChanged =
    item &&
    (item.cardType !== card ||
      (item.crop ?? false) !== crop ||
      (item.defaultLabel ?? "") !== label);
  async function updateSavedInput(remove = false) {
    try {
      if (remove && item?.id) {
        if (!window.confirm(`Delete the saved entry for ${item.path}?`)) return;
        await library.remove(item);
      } else {
        await library.save(
          inputType,
          inputPath.trim(),
          {
            cardType: card,
            crop,
            defaultLabel: label,
          },
          item?.id,
        );
      }
      setError("");
    } catch (cause) {
      setError((cause as Error).message);
    }
  }

  function start(event: FormEvent) {
    event.preventDefault();
    setError("");
    props.act(async () => {
      try {
        const body = {
          ...selection.model,
          name: name.trim() || generatedName,
          input_type: inputType,
          input_path: inputPath.trim(),
          card_type: card,
          crop,
          device,
          batch_size: batchSize,
          default_label: label || null,
          threshold: selection.thresholdValue,
          output_name: saveFull ? "inference_out.csv" : output.trim(),
          save_full_results: saveFull,
          output_root: saveFull ? outputRoot?.trim() || null : null,
          output_prefix: saveFull
            ? outputPrefix.trim() || "results"
            : "results",
        };
        const result =
          inputSource === "server"
            ? await submit(endpoints.inference.direct, body)
            : await (() => {
                const data = new FormData();
                data.append("request", JSON.stringify(body));
                for (const file of uploadFiles)
                  data.append(
                    "files",
                    file,
                    file.webkitRelativePath || file.name,
                  );
                return api(endpoints.inference.upload, {
                  method: "POST",
                  body: data,
                  headers: { "Idempotency-Key": requestId() },
                });
              })();
        props.onCreated(result.resource_id);
      } catch (cause) {
        setError((cause as Error).message);
        throw cause;
      }
    }, "Inference queued.");
  }

  return (
    <Card
      title="Predict images"
      subtitle="Choose a checkpoint and your input. No dataset or model registration needed."
    >
      <form onSubmit={start} aria-label="Direct inference">
        <div className="section-label">
          <span className="section-number">1</span> Choose a checkpoint
        </div>
        <InferenceCheckpointFields {...selection.fields} />
        <div className="section-label">
          <span className="section-number">2</span> Choose your input
        </div>
        <Field label="Input source">
          <select
            value={inputSource}
            onChange={(event) => {
              setInputSource(event.target.value);
              setUploadFiles([]);
              setError("");
            }}
          >
            <option value="server">Server path</option>
            <option value="images">Upload images</option>
            <option value="folder">Upload image folder</option>
          </select>
        </Field>
        {inputSource !== "server" && (
          <InferenceUploadInput
            key={inputSource}
            folder={inputSource === "folder"}
            files={uploadFiles}
            onChange={setUploadFiles}
          />
        )}
        <div className="form-grid">
          {inputSource === "server" && (
            <Field label="Input type">
              <select
                value={inputType}
                onChange={(event) => {
                  setInputType(event.target.value as InputType);
                  setError("");
                }}
              >
                {Object.entries(inputTypes).map(([value, item]) => (
                  <option key={value} value={value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field
            label="Card type for inference"
            hint="Used for images and CSV rows without a card_type value."
          >
            <select
              value={card}
              onChange={(event) => setCard(event.target.value)}
            >
              <option value="mykadfront">MyKad front</option>
              <option value="mykadback">MyKad back</option>
              <option value="mykadfront_2026">MyKad front 2026</option>
              <option value="mykadback_2026">MyKad back 2026</option>
            </select>
          </Field>
        </div>
        {inputSource === "server" && (
          <>
            {savedInputs.length > 0 && (
              <Field label="Saved input paths">
                <select
                  value={selectedInput < 0 ? "" : selectedInput}
                  onChange={(event) => {
                    const item = savedInputs[Number(event.target.value)];
                    setInputPath(item.path);
                    setInputType(item.type);
                    setCard(item.cardType ?? "mykadfront");
                    setCrop(item.crop ?? false);
                    setLabel(item.defaultLabel ?? "");
                  }}
                >
                  <option value="" disabled>
                    Choose a saved path
                  </option>
                  {savedInputs.map((item, index) => (
                    <option key={index} value={index}>
                      {inputTypes[item.type].label} · {item.path}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field
              label="Input path on server"
              hint={inputTypes[inputType].hint}
            >
              <input
                required
                value={inputPath}
                onChange={(event) => setInputPath(event.target.value)}
                placeholder={inputTypes[inputType].placeholder}
              />
            </Field>
            <button
              type="button"
              className="secondary"
              disabled={!inputPath.trim() || library.loading || library.busy}
              onClick={() => void updateSavedInput(!!item?.id)}
            >
              {savedInputs[selectedInput]?.id
                ? "Delete saved path"
                : "Save path on server"}
            </button>
            {item?.id && optionsChanged && (
              <button
                type="button"
                className="secondary"
                disabled={library.loading || library.busy}
                onClick={() => void updateSavedInput()}
              >
                Update saved options
              </button>
            )}
          </>
        )}
        {inputSource === "server" && inputType === "batch_config" && (
          <details className="inner-details">
            <summary>Batch YAML example</summary>
            <pre>
              {
                "base_dir: /path/to/csv_folder\ncsv_files:\n  - genuine.csv\n  - tamper.csv"
              }
            </pre>
            <p className="muted">
              An omitted or relative base_dir uses the backend project folder.
              Missing CSV files are reported before starting.
            </p>
          </details>
        )}
        <label className="check-field">
          <input
            type="checkbox"
            checked={crop}
            onChange={(event) => setCrop(event.target.checked)}
          />
          Crop cards before prediction
        </label>
        <div className="section-label">
          <span className="section-number">3</span> Run and save results
        </div>
        <DeviceSelect value={device} onChange={setDevice} gpus={props.gpus} />
        <label className="check-field">
          <input
            type="checkbox"
            checked={saveFull}
            onChange={(event) => setSaveFull(event.target.checked)}
          />
          Save full results
        </label>
        <p className="muted">
          Save predictions, evaluation reports, and misclassified images.
          Evaluation requires known labels.
        </p>
        {saveFull && (
          <div className="form-grid">
            <Field
              label="Output location on server"
              hint="Choose an absolute server folder. Each run gets a new timestamped subfolder; missing folders are created automatically."
            >
              <input
                value={outputRoot ?? outputSettings.data.results_root ?? ""}
                onChange={(event) => setOutputRoot(event.target.value)}
                placeholder={
                  outputSettings.data.results_root ||
                  "Loading default location…"
                }
              />
              {outputRoot !== null && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setOutputRoot(null)}
                >
                  Use default location
                </button>
              )}
            </Field>
            <Field
              label="Output folder name"
              hint={`Saved to ${outputRoot?.trim() || outputSettings.data.results_root || "results"}/${outputPrefix || "results"}_<timestamp>/`}
            >
              <input
                value={outputPrefix}
                maxLength={80}
                pattern="[A-Za-z0-9][A-Za-z0-9_\-]*"
                onChange={(event) => setOutputPrefix(event.target.value)}
                placeholder="results"
              />
            </Field>
          </div>
        )}
        <details className="inner-details">
          <summary>Result name and advanced options</summary>
          <div className="form-grid">
            <Field
              label="Inference run name"
              hint="Leave blank to use the input name, checkpoint, and card type."
            >
              <input
                maxLength={120}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={generatedName}
              />
            </Field>
            {!saveFull && (
              <Field
                label="Results CSV filename"
                hint="Saved with the job and available to download when ready."
              >
                <input
                  required
                  maxLength={120}
                  pattern="[A-Za-z0-9][A-Za-z0-9_.\-]*\.csv"
                  value={output}
                  onChange={(event) => setOutput(event.target.value)}
                />
              </Field>
            )}
            <Field label="Images per batch">
              <input
                type="number"
                min={1}
                max={1024}
                required
                value={batchSize}
                onChange={(event) => setBatchSize(Number(event.target.value))}
              />
            </Field>
            <Field label="Known label (optional)">
              <select
                value={label}
                onChange={(event) => setLabel(event.target.value)}
              >
                <option value="">Unknown / use CSV labels</option>
                <option value="genuine">Genuine</option>
                <option value="tamper">Tampered</option>
              </select>
            </Field>
            <ThresholdOverrideField
              key={selection.thresholdSource}
              {...selection.thresholdProps}
            />
          </div>
        </details>
        <Notice error>{error || library.error}</Notice>
        <p className="muted">
          Results are saved automatically. You can follow progress in Jobs and
          download the predictions here.
        </p>
        {props.busy && inputSource !== "server" && (
          <p role="status">Uploading images and preparing the inference job…</p>
        )}
        <BusyButton
          busy={props.busy}
          disabled={
            (inputSource === "server"
              ? !inputPath.trim()
              : !uploadFiles.length) || !selection.ready
          }
        >
          Run inference
        </BusyButton>
      </form>
    </Card>
  );
}
