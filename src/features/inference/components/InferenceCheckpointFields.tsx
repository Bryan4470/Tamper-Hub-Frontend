import { Field } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import type { useInferenceCheckpoint } from "@/hooks/useInferenceCheckpoint";

export function InferenceCheckpointFields({
  models,
  saved,
  modelSource,
  setModelSource,
  modelChoice,
  setModelChoice,
  checkpoint,
  setCheckpoint,
  config,
  setConfig,
  selectedCheckpointPath,
}: ReturnType<typeof useInferenceCheckpoint>["fields"]) {
  return (
    <>
      <Field label="Checkpoint source">
        <select
          aria-label="Checkpoint source"
          value={modelSource}
          onChange={(event) =>
            setModelSource(event.target.value as "saved" | "path")
          }
        >
          <option value="saved">Choose a saved checkpoint</option>
          <option value="path">Enter a checkpoint path</option>
        </select>
      </Field>
      {modelSource === "saved" ? (
        <>
          <Field label="Saved checkpoint">
            <select
              required
              aria-label="Saved checkpoint"
              value={modelChoice}
              onChange={(event) => setModelChoice(event.target.value)}
            >
              <option value="">Choose a checkpoint</option>
              <optgroup label="Models">
                {models.map((model) => (
                  <option key={model.id} value={`model:${model.id}`}>
                    {model.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Training checkpoints">
                {saved.data.items.map((item) => (
                  <option key={item.id} value={`saved:${item.id}`}>
                    {item.run_name} · {item.name}
                  </option>
                ))}
              </optgroup>
            </select>
          </Field>
          {selectedCheckpointPath && (
            <p className="notice">
              Checkpoint file: <code>{selectedCheckpointPath}</code>
            </p>
          )}
          <Notice error>{saved.error}</Notice>
          {!saved.loading && !models.length && !saved.data.items.length && (
            <p className="muted">
              No saved checkpoints found. Select “Enter a checkpoint path”
              above.
            </p>
          )}
        </>
      ) : (
        <div className="form-grid">
          <Field label="Checkpoint file">
            <input
              required
              value={checkpoint}
              onChange={(event) => setCheckpoint(event.target.value)}
              placeholder="/path/to/checkpoint.pth"
            />
          </Field>
          <Field
            label="Configuration file (optional)"
            hint="Uses config.yaml beside the checkpoint or in its run folder; otherwise the server's default config."
          >
            <input
              value={config}
              onChange={(event) => setConfig(event.target.value)}
              placeholder="Auto-detect config.yaml"
            />
          </Field>
        </div>
      )}
    </>
  );
}
