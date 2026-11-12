import { type FormEvent, useState } from "react";
import { api, submit } from "@/api/client";
import { endpoints } from "@/api/endpoints";
import { emptyPage, type Page, type Row } from "@/api/types";
import type { HubProps } from "@/app/types";
import { ComparisonSourcePicker } from "@/features/comparison/components/ComparisonSourcePicker";
import { BusyButton } from "@/components/ui/BusyButton";
import { Card } from "@/components/ui/Card";
import { Field } from "@/components/ui/Field";
import { useRemote } from "@/hooks/useRemote";
import { short } from "@/utils/format";
import { Notice } from "@/components/ui/Notice";
import type {
  ComparisonPreflight,
  ComparisonSource,
} from "@/features/comparison/types";

export function ComparisonForm(
  props: Pick<HubProps, "revision" | "busy" | "act"> & {
    onCreated: (id: string) => void;
    initial?: Row;
  },
) {
  const evaluations = useRemote<
    Omit<Page, "items"> & { items: ComparisonSource[] }
  >(endpoints.comparisons.sources, { ...emptyPage, items: [] }, props.revision);

  const allSources = evaluations.data.items;
  const [baseline, setBaseline] = useState(
      props.initial?.baseline_evaluation_id || "",
    ),
    [candidates, setCandidates] = useState<string[]>(
      props.initial?.candidate_evaluation_ids || [],
    ),
    [name, setName] = useState(
      props.initial ? `${props.initial.name} (copy)` : "Candidate vs baseline",
    );
  const [metric, setMetric] = useState(props.initial?.metric || "frr"),
    [coverage, setCoverage] = useState(
      props.initial?.coverage_policy || "strict",
    ),
    [threshold, setThreshold] = useState(
      props.initial?.threshold_policy || "same",
    );

  const [purpose, setPurpose] = useState(
    props.initial?.purpose || "exploratory",
  );
  const successful = allSources.filter(
    (source) =>
      !source.split || purpose === "exploratory" || source.split === purpose,
  );
  const [preflight, setPreflight] = useState<ComparisonPreflight | null>(null);
  const [checkedSetup, setCheckedSetup] = useState("");
  const payload = {
    name,
    purpose,
    baseline_evaluation_id: baseline,
    candidate_evaluation_ids: candidates,
    metric,
    coverage_policy: coverage,
    threshold_policy: threshold,
  };
  const setupKey = JSON.stringify(payload);
  const currentPreflight = checkedSetup === setupKey ? preflight : null;
  function compare(e: FormEvent) {
    e.preventDefault();
    props.act(
      async () => {
        if (!currentPreflight) {
          const result = await api<ComparisonPreflight>(
            endpoints.comparisons.preflight,
            { method: "POST", body: setupKey },
          );
          setPreflight(result);
          setCheckedSetup(setupKey);
          return;
        }
        if (!currentPreflight.comparable) return;
        const r = await submit(endpoints.comparisons.create, payload);
        props.onCreated(r.resource_id);
      },
      currentPreflight ? "Comparison queued." : "Evidence checked.",
    );
  }

  return (
    <Card
      title="Set up a comparison"
      subtitle="Reuse saved checkpoint, evaluation or inference predictions. No model inference is launched."
    >
      <Notice error>{evaluations.error}</Notice>
      <form onSubmit={compare}>
        <div className="form-grid">
          <Field label="Comparison name">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </Field>
          <Field label="Purpose">
            <select
              value={purpose}
              onChange={(e) => {
                setPurpose(e.target.value);
                setBaseline("");
                setCandidates([]);
              }}
            >
              <option value="exploratory">Exploratory production review</option>
              <option value="validation">Validation / model selection</option>
              <option value="test">Held-out test assessment</option>
            </select>
          </Field>
          <Field label="Baseline evidence">
            <select
              required
              value={baseline}
              onChange={(e) => {
                setBaseline(e.target.value);
                setCandidates((c) => c.filter((id) => id !== e.target.value));
              }}
            >
              <option value="">Choose baseline</option>
              {successful.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} · {e.model_name} · {e.kind} · {short(e.id)}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <ComparisonSourcePicker
          sources={successful.filter((source) => source.id !== baseline)}
          selected={candidates}
          onChange={setCandidates}
        />
        {successful
          .filter(
            (source) =>
              source.id === baseline || candidates.includes(source.id),
          )
          .map((source) => (
            <p className="muted comparison-source-path" key={source.id}>
              <strong>
                {source.id === baseline ? "Baseline" : "Candidate"}:{" "}
                {source.model_name}
              </strong>
              <br />
              {source.checkpoint_path || "Checkpoint path unavailable"}
            </p>
          ))}
        <div className="form-grid three">
          <Field label="Focus metric">
            <select value={metric} onChange={(e) => setMetric(e.target.value)}>
              {[
                ["frr", "Lowest FRR"],
                ["far", "Lowest FAR"],
                ["f2_score", "Highest F2"],
                ["f1_score", "Highest F1"],
                ["auc_roc", "Highest ROC AUC"],
                ["accuracy", "Highest accuracy"],
              ].map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Sample coverage">
            <select
              value={coverage}
              onChange={(e) => setCoverage(e.target.value)}
            >
              <option value="strict">Require matching coverage</option>
              <option value="intersection">
                Recalculate on common samples
              </option>
            </select>
          </Field>
          <Field label="Threshold policy">
            <select
              value={threshold}
              onChange={(e) => setThreshold(e.target.value)}
            >
              <option value="same">Require the same thresholds</option>
              <option value="per_evaluation">
                Use each evaluation's thresholds
              </option>
            </select>
          </Field>
        </div>
        {currentPreflight && (
          <div className="comparison-preflight">
            <Notice error={!currentPreflight.comparable}>
              {currentPreflight.comparable
                ? `${currentPreflight.common_samples} common eligible samples. Review coverage before saving.`
                : currentPreflight.reasons.join(" · ")}
            </Notice>
            {currentPreflight.rows.map((row, index) => (
              <p key={index}>
                <strong>{row.name}</strong>: {row.valid_samples}/
                {row.expected_samples} eligible · {row.failed_samples} failures
                · {row.excluded_from_comparison} excluded
              </p>
            ))}
            <p className="muted">{currentPreflight.warnings.join(" ")}</p>
          </div>
        )}
        <div className="form-actions">
          <BusyButton
            busy={props.busy}
            disabled={
              !baseline ||
              !candidates.length ||
              !!(currentPreflight && !currentPreflight.comparable)
            }
          >
            {currentPreflight ? "Save comparison" : "Check evidence"}
          </BusyButton>
        </div>
      </form>
    </Card>
  );
}
