import { useState, type FormEvent } from "react";
import { api } from "@/api/client";
import { endpoints } from "@/api/endpoints";
import type { CodexOptions } from "@/api/codexTypes";
import { Card } from "@/components/ui/Card";
import { Field } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { BusyButton } from "@/components/ui/BusyButton";
import { CodexQuestionForm } from "@/features/codex/components/CodexQuestionForm";

export function CodexPage() {
  const [token, setToken] = useState("");
  const [options, setOptions] = useState<CodexOptions>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function connect(event?: FormEvent) {
    event?.preventDefault();
    setBusy(true);
    setError("");
    try {
      setOptions(
        await api<CodexOptions>(endpoints.codex.options, {
          headers: { "X-Tamper-Codex-Token": token },
        }),
      );
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card
      title={options ? "Ask Codex" : "Connect to Codex"}
      action={
        options && (
          <button
            className="secondary"
            onClick={() => {
              setOptions(undefined);
              setToken("");
            }}
          >
            Disconnect
          </button>
        )
      }
    >
      {options ? (
        <>
          <p>Data folders</p>
          {options.roots.map((root) => (
            <div className="result-path" key={root}>
              {root}
            </div>
          ))}
          {options.signedIn ? (
            <CodexQuestionForm token={token} skills={options.skills} />
          ) : (
            <>
              <Notice>
                Sign in to the dedicated Codex account on the Hub host to enable
                questions and skills.
              </Notice>
              <pre className="codex-answer">
                docker exec -it tamper-codex-codex-gateway-1 codex login
                --device-auth
              </pre>
              <BusyButton busy={busy} onClick={() => void connect()}>
                Check sign-in
              </BusyButton>
            </>
          )}
        </>
      ) : window.isSecureContext ? (
        <form onSubmit={connect}>
          <Field
            label="Workspace access token"
            hint="Use the Hub’s Codex access token. Your browser keeps it only while this page is open."
          >
            <input
              type="password"
              autoComplete="off"
              required
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
          </Field>
          <BusyButton busy={busy} disabled={!token.trim()}>
            Connect
          </BusyButton>
        </form>
      ) : (
        <Notice>
          Open Tamper Hub through your localhost port forward or HTTPS to enter
          the workspace access token.
        </Notice>
      )}
      <Notice error>{error}</Notice>
    </Card>
  );
}
