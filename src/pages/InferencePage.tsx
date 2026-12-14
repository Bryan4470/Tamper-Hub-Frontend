import { RunInferencePaths } from "@/features/inference/components/RunInferencePaths";
import { useInferencePaths } from "@/hooks/useInferencePaths";
import { useState } from "react";
import { endpoints } from "@/api/endpoints";
import { emptyPage, type Page } from "@/api/types";
import type { HubProps } from "@/app/types";
import { Table } from "@/components/data-display/Table";
import { inferenceRunColumns } from "@/features/inference/components/inferenceRunColumns";
import { describeRun } from "@/features/inference/utils/runDescription";
import { Card } from "@/components/ui/Card";
import { Empty } from "@/components/ui/Empty";
import { BatchInferenceForm } from "@/features/inference/components/BatchInferenceForm";
import { DirectInferenceForm } from "@/features/inference/components/DirectInferenceForm";
import { InferenceRunDetails } from "@/features/inference/components/InferenceRunDetails";
import { DeleteJobButton } from "@/features/jobs/components/DeleteJobButton";
import { useRemote } from "@/hooks/useRemote";

export function InferencePage(props: HubProps) {
  const library = useInferencePaths(props.revision);
  const [pathsOpened, setPathsOpened] = useState(false);
  const [selected, setSelected] = useState(
      props.target.startsWith("inference_") ? props.target : "",
    ),
    [selectedModels, setSelectedModels] = useState<string[]>(
      props.target.startsWith("model_") ? [props.target] : [],
    );
  const [device, setDevice] = useState("cpu"),
    [crop, setCrop] = useState(false);
  const runs = useRemote<Page>(
    endpoints.inference.list(100),
    emptyPage,
    props.revision,
  );

  return (
    <div>
      {selected && (
        <>
          <div className="form-actions">
            <button className="secondary" onClick={() => setSelected("")}>
              ← Back to inference runs
            </button>
          </div>
          <InferenceRunDetails {...props} key={selected} selected={selected} />
        </>
      )}
      <div hidden={Boolean(selected)}>
        <details
          className="card"
          onToggle={(event) => {
            if (event.currentTarget.open) setPathsOpened(true);
          }}
        >
          <summary>Inference paths</summary>
          {pathsOpened && (
            <RunInferencePaths
              library={library}
              revision={props.revision}
              models={props.models}
              gpus={props.gpus}
              onOpen={setSelected}
            />
          )}
        </details>
        <DirectInferenceForm
          library={library}
          {...props}
          initialModel={props.target.startsWith("model_") ? props.target : ""}
          onCreated={setSelected}
        />
        <Card title="Inference runs" className="inference-run-list">
          {runs.data.items.length ? (
            <Table
              rows={runs.data.items.map((run) => ({
                ...run,
                display: describeRun(run, props.models, props.datasets),
              }))}
              columns={[
                ...inferenceRunColumns,
                {
                  key: "delete",
                  label: "Actions",
                  render: (run) => (
                    <DeleteJobButton
                      jobId={run.job_id}
                      status={run.status}
                      name={run.name || run.id}
                      busy={props.busy}
                      act={props.act}
                      onDeleted={() => {
                        if (selected === run.id) setSelected("");
                      }}
                    />
                  ),
                },
              ]}
              selected={selected}
              onRow={(r) => {
                setSelected(r.id);
              }}
            />
          ) : (
            <Empty title="No inference runs yet">
              Choose a checkpoint and input above to generate predictions.
            </Empty>
          )}
        </Card>
        <details className="inner-details">
          <summary>Registered datasets</summary>
          <div className="inference-workspace">
            <div>
              <BatchInferenceForm
                {...props}
                device={device}
                setDevice={setDevice}
                crop={crop}
                setCrop={setCrop}
                selectedModels={selectedModels}
                setSelectedModels={setSelectedModels}
                onCreated={setSelected}
              />
            </div>
          </div>
        </details>
      </div>
    </div>
  );
}
