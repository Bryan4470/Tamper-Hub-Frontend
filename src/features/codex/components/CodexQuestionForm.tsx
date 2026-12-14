import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "@/api/client";
import { endpoints } from "@/api/endpoints";
import { Field } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";

export function CodexQuestionForm({
  token,
  skills,
}: {
  token: string;
  skills: string[];
}) {
  const [skill, setSkill] = useState("");
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  async function ask(event: FormEvent) {
    event.preventDefault();
    if (active.current || !question.trim()) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError("");
    setAnswer("");
    try {
      const result = await api<{ answer: string }>(endpoints.codex.ask, {
        signal: controller.signal,
        method: "POST",
        headers: { "X-Tamper-Codex-Token": token },
        body: JSON.stringify({ skill, question: question.trim() }),
      });
      setAnswer(result.answer);
    } catch (cause) {
      setError(
        controller.signal.aborted
          ? "Request cancelled."
          : (cause as Error).message,
      );
    } finally {
      active.current = null;
      setBusy(false);
    }
  }
  return (
    <>
      <form className="codex-form" onSubmit={ask}>
        <Field label="Skill">
          <select
            aria-label="Skill"
            disabled={busy}
            value={skill}
            onChange={(e) => setSkill(e.target.value)}
          >
            <option value="">General question</option>
            {skills.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </Field>
        <Field
          label="Question or skill instructions"
          hint="Include a run name or file path when asking about a specific result."
        >
          <textarea
            required
            disabled={busy}
            rows={4}
            maxLength={8000}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
        </Field>
        <div className="form-actions">
          <button disabled={busy || !question.trim()}>
            {skill ? "Run skill" : "Ask Codex"}
          </button>
          {busy && (
            <button
              type="button"
              className="secondary"
              onClick={() => active.current?.abort()}
            >
              Cancel
            </button>
          )}
        </div>
      </form>
      {busy && <p role="status">Codex is working…</p>}
      <Notice error>{error}</Notice>
      {answer && (
        <section aria-label="Codex answer">
          <h3>Answer</h3>
          <div className="codex-answer">{answer}</div>
        </section>
      )}
    </>
  );
}
