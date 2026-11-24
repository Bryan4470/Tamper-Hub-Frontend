import { useState } from "react";
import type { HubProps } from "@/app/types";
import { Table } from "@/components/data-display/Table";
import { Card } from "@/components/ui/Card";
import { Empty } from "@/components/ui/Empty";
import { Notice } from "@/components/ui/Notice";
import { Status } from "@/components/ui/Status";
import { JobName } from "@/features/jobs/components/JobName";
import { JobDetails } from "@/features/jobs/components/JobDetails";
import { useJobs } from "@/hooks/useJobs";
import { pct, short } from "@/utils/format";

export function JobsPage(props: HubProps) {
  const [filter, setFilter] = useState(""),
    [selected, setSelected] = useState(props.target);
  const [kind, setKind] = useState("");
  const jobs = useJobs(filter, kind, props.revision);

  return (
    <div className="workspace-grid jobs-workspace">
      <Card
        title="All jobs"
        action={
          <div className="results-filters">
            <select
              aria-label="Filter jobs by type"
              value={kind}
              onChange={(event) => setKind(event.target.value)}
            >
              <option value="">All job types</option>
              {[
                ["training", "Training"],
                ["inference", "Inference"],
                ["gradcam", "Grad-CAM"],
                ["evaluation", "Evaluation"],
                ["sweep", "Threshold sweep"],
                ["comparison", "Comparison"],
                ["prediction", "Prediction"],
              ].map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter jobs by status"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="">All statuses</option>
              {[
                "queued",
                "preparing",
                "running",
                "succeeded",
                "failed",
                "cancelled",
                "interrupted",
              ].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </div>
        }
      >
        <Notice error>{jobs.error}</Notice>
        {jobs.loading ? (
          <p role="status">Loading jobs…</p>
        ) : jobs.data.items.length ? (
          <Table
            rows={jobs.data.items}
            selected={selected}
            columns={[
              {
                key: "name",
                label: "Experiment / run",
                render: (r) => (
                  <>
                    <JobName
                      id={r.id}
                      name={r.name || `${r.kind} job`}
                      onSelect={() => setSelected(r.id)}
                      act={props.act}
                      busy={props.busy}
                    />
                    <small className="subcell">
                      {r.kind} · {short(r.id)}
                    </small>
                  </>
                ),
              },
              {
                key: "status",
                label: "Status",
                render: (r) => <Status value={r.status} />,
              },
              {
                key: "progress",
                label: "Progress",
                render: (r) => pct(r.progress),
              },
              { key: "phase", label: "Activity" },
              {
                key: "created_at",
                label: "Created",
                render: (r) =>
                  r.created_at ? new Date(r.created_at).toLocaleString() : "—",
              },
              {
                key: "device",
                label: "Device",
                render: (r) => short(r.device),
              },
            ]}
          />
        ) : (
          <Empty title="No jobs to show">
            {kind || filter
              ? "No jobs match these filters. Try another type or status."
              : "Submitted work appears here and continues after you close the browser."}
          </Empty>
        )}
      </Card>
      <div>
        {selected ? (
          <JobDetails
            {...props}
            key={selected}
            selected={selected}
            onDeleted={() => setSelected("")}
          />
        ) : (
          <Card title="Job details">
            <Empty title="Select a job">
              Choose a job to follow its progress, inspect logs, or cancel
              queued work.
            </Empty>
          </Card>
        )}
      </div>
    </div>
  );
}
