import { useState } from "react";
import { endpoints } from "@/api/endpoints";
import { emptyPage, type Page, type Row } from "@/api/types";
import type { HubProps } from "@/app/types";
import { Table } from "@/components/data-display/Table";
import { Card } from "@/components/ui/Card";
import { Empty } from "@/components/ui/Empty";
import { Status } from "@/components/ui/Status";
import { ComparisonForm } from "@/features/comparison/components/ComparisonForm";
import { ComparisonResults } from "@/features/comparison/components/ComparisonResults";
import { CheckpointComparison } from "@/features/comparison/components/CheckpointComparison";
import { useRemote } from "@/hooks/useRemote";
import { Modal } from "@/components/ui/Modal";
import { number } from "@/utils/format";

export function ComparisonPage(props: HubProps) {
  const [selected, setSelected] = useState(props.target);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<Row | undefined>();
  const [summaryOnly, setSummaryOnly] = useState(false);
  const comparisons = useRemote<Page>(
    endpoints.comparisons.list(100),
    emptyPage,
    props.revision,
  );

  return (
    <>
      <div className="form-actions">
        <button
          onClick={() => {
            setDraft(undefined);
            setCreating(true);
          }}
        >
          New comparison
        </button>
        <button
          className="secondary"
          onClick={() => setSummaryOnly(!summaryOnly)}
        >
          {summaryOnly ? "Hide" : "Show"} checkpoint summaries (summary only)
        </button>
      </div>
      {summaryOnly && <CheckpointComparison revision={props.revision} />}
      {creating && (
        <Modal
          title="New comparison"
          busy={props.busy}
          onClose={() => setCreating(false)}
        >
          <ComparisonForm
            {...props}
            initial={draft}
            onCreated={(id) => {
              setSelected(id);
              setCreating(false);
            }}
          />
        </Modal>
      )}
      <Card title="Saved comparisons">
        {comparisons.data.items.length ? (
          <Table
            rows={comparisons.data.items}
            selected={selected}
            onRow={(r) => setSelected(r.id)}
            columns={[
              { key: "name", label: "Comparison" },
              {
                key: "status",
                label: "Status",
                render: (r) => <Status value={r.status} />,
              },
              {
                key: "compatible",
                label: "Evidence",
                render: (r) =>
                  r.result
                    ? r.result.comparable
                      ? "Aligned · review provenance"
                      : "Review mismatches"
                    : "Pending",
              },
              {
                key: "common",
                label: "Common samples",
                render: (r) => number(r.result?.common_samples),
              },
              {
                key: "duplicate",
                label: "Actions",
                render: (row) => (
                  <button
                    className="secondary small"
                    onClick={() => {
                      setDraft(row);
                      setCreating(true);
                    }}
                  >
                    Duplicate setup
                  </button>
                ),
              },
            ]}
          />
        ) : (
          <Empty title="Choose your first baseline">
            Choose saved inference or evaluation evidence to create a
            comparison.
          </Empty>
        )}
      </Card>
      {selected && (
        <ComparisonResults
          key={selected}
          {...props}
          selected={selected}
          onDeleted={() => setSelected("")}
        />
      )}
    </>
  );
}
