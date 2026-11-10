import { useState, type FormEvent } from "react";

async function readJson(res: Response) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { error: `Unexpected response from the server (${res.status}). Check the backend terminal.` };
  }
}

export default function RuntimeCard(props: { projectId: number; initialPort: number }) {
  const { projectId, initialPort } = props;
  const [savedPort, setSavedPort] = useState(initialPort);
  const [value, setValue] = useState(String(initialPort));
  const [saving, setSaving] = useState(false);
  const [pendingDeploy, setPendingDeploy] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const port = Number(value);
  const valid = value.trim() !== "" && Number.isInteger(port) && port >= 1 && port <= 65535;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!valid || port === savedPort) return;
    setSaving(true);
    setError(null);
    setInfo(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/port`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ port }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
      setSavedPort(port);
      setPendingDeploy(true);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function deployNow() {
    setDeploying(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/deploy`, { method: "POST" });
      const data = await readJson(res);
      if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
      setPendingDeploy(false);
      setInfo(`Deploy queued at ${String(data.commitSha).slice(0, 7)}. Follow it on the Builds page.`);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setDeploying(false);
    }
  }

  return (
    <div className="card">
      <div className="card-header">Runtime</div>

      {pendingDeploy && (
        <div className="banner">
          <span>Port saved. It applies on the next deploy; the running container keeps its current port.</span>
          <button className="btn" disabled={deploying} onClick={deployNow}>
            {deploying ? "Queuing…" : "Deploy now"}
          </button>
        </div>
      )}
      {info && <div className="inline-info">{info}</div>}
      {error && <div className="inline-error">{error}</div>}

      <form className="port-form" onSubmit={save}>
        <label htmlFor="app-port">App port</label>
        <input
          id="app-port"
          inputMode="numeric"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          autoComplete="off"
        />
        <button className="btn" type="submit" disabled={saving || !valid || port === savedPort}>
          {saving ? "Saving…" : "Save"}
        </button>
        {value.trim() !== "" && !valid && (
          <span className="field-error">Enter a whole number from 1 to 65535</span>
        )}
      </form>

      <div className="hint">
        The port your app listens on inside the container. superways-deploy also sets the{" "}
        <code>PORT</code> environment variable to this value, so apps that read <code>PORT</code> need no
        changes. If your app hardcodes a port, enter that port here.
      </div>
    </div>
  );
}