import { useState } from "react";
import { api } from "@/api/client";
import { endpoints } from "@/api/endpoints";
import type { Row } from "@/api/types";
import type { HubProps } from "@/app/types";
import { Field } from "@/components/ui/Field";

export function ComparisonReview({
  detail,
  act,
}: {
  detail: Row;
  act: HubProps["act"];
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(detail.name || "");
  const [notes, setNotes] = useState(detail.review_notes || "");
  const [version, setVersion] = useState(detail.updated_at);
  const [busy, setBusy] = useState(false);
  if (!editing)
    return (
      <>
        <p>{detail.review_notes || "No review notes yet."}</p>
        <button
          className="secondary"
          onClick={() => {
            setName(detail.name);
            setNotes(detail.review_notes || "");
            setVersion(detail.updated_at);
            setEditing(true);
          }}
        >
          Edit name and notes
        </button>
      </>
    );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        void act(async () => {
          try {
            await api(endpoints.comparisons.detail(detail.id), {
              method: "PATCH",
              body: JSON.stringify({
                name,
                review_notes: notes,
                expected_updated_at: version,
              }),
            });
            setEditing(false);
          } finally {
            setBusy(false);
          }
        }, "Review saved.");
      }}
    >
      <Field label="Saved comparison name">
        <input
          required
          maxLength={200}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <Field label="Review notes">
        <textarea
          rows={4}
          maxLength={20000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </Field>
      <div className="form-actions">
        <button disabled={busy}>Save review</button>
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => setEditing(false)}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
