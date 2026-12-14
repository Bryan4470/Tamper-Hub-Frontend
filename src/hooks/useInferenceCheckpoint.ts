import { useState } from "react";
import { endpoints } from "@/api/endpoints";
import type { SavedCheckpointList } from "@/api/studioTypes";
import type { HubProps } from "@/app/types";
import { useRemote } from "@/hooks/useRemote";

export function useInferenceCheckpoint(
  models: HubProps["models"],
  revision: number,
  card: string,
  initialModel = "",
) {
  const saved = useRemote<SavedCheckpointList>(
    endpoints.studio.checkpoints,
    { items: [] },
    revision,
    60000,
  );
  const [modelSource, setModelSource] = useState<"saved" | "path">("saved");
  const [modelChoice, setModelChoice] = useState(
    initialModel ? `model:${initialModel}` : "",
  );
  const [checkpoint, setCheckpoint] = useState("");
  const [config, setConfig] = useState("");
  const [thresholdOverride, setThresholdOverride] = useState<{
    source: string;
    value: string;
  } | null>(null);
  const savedCheckpoint = saved.data.items.find(
    (item) => `saved:${item.id}` === modelChoice,
  );
  const selectedCheckpointPath =
    savedCheckpoint?.checkpoint_path ||
    models.find((item) => `model:${item.id}` === modelChoice)?.checkpoint_path;

  const model =
    modelSource === "path"
      ? {
          checkpoint_path: checkpoint.trim(),
          config_path: config.trim() || null,
        }
      : savedCheckpoint
        ? {
            checkpoint_path: savedCheckpoint.checkpoint_path,
            config_path: savedCheckpoint.config_path,
          }
        : {
            model_id: models.find((item) => `model:${item.id}` === modelChoice)
              ?.id,
          };

  const defaultsPath =
    model.model_id || model.checkpoint_path
      ? endpoints.inference.defaults(model)
      : null;
  const thresholdSource = `${defaultsPath}:${card}`;
  const threshold =
    thresholdOverride?.source === thresholdSource
      ? thresholdOverride.value
      : "";

  return {
    fields: {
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
    },
    model,
    ready: Boolean(defaultsPath),
    name:
      model.checkpoint_path ||
      selectedCheckpointPath ||
      models.find((item) => item.id === model.model_id)?.name ||
      "",
    thresholdSource,
    thresholdValue: threshold === "" ? null : Number(threshold),
    thresholdProps: {
      defaultsPath,
      card,
      override: threshold,
      onChange: (value: string) =>
        setThresholdOverride({ source: thresholdSource, value }),
    },
  };
}
