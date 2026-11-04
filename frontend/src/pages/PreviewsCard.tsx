import { useCallback, useEffect, useState } from "react";

interface Preview {
  id: number;
  pr_number: number;
  name: string;
  branch: string;
  head_sha: string;
  state: string;
  updated_at: string;
  closed_at: string | null;
  deployment_status: string | null;
}

async function readJson(res: Response) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { error: `Unexpected response from the server (${res.status}). Check the backend terminal.` };
  }
}

// what to show for a preview: closed PRs are "closed"; an open PR with no deployment yet is still building
function statusOf(p: Preview): string {
  if (p.state !== "open") return "closed";
  return p.deployment_status ?? "building";
}

export default function PreviewsCard(props: { projectId: number; fullName: string; initialEnabled: boolean }) {
  const { projectId, fullName, initialEnabled } = props;
  const [enabled, setEnabled] = useState(initialEnabled);
  const [previews, setPreviews] = useState<Preview[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/projects/${projectId}/previews`);
    if (res.ok) setPreviews(await res.json());
  }, [projectId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [load]);

  async function toggle() {
    const next = !enabled;
    if (!next && !window.confirm("Turn previews off? Any open previews will be removed.")) return;

    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/previews`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: next }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
      setEnabled(next);
      setInfo(
        next
          ? "Previews are on. A preview is built when a pull request is opened or updated."
          : `Previews are off.${data.removedPreviews ? ` ${data.removedPreviews} open preview(s) are being removed.` : ""}`
      );
      await load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <div className="card-header">Preview deployments</div>

      <div className="toggle-row">
        <div>
          <span className={`badge ${enabled ? "running" : "closed"}`}>{enabled ? "On" : "Off"}</span>
          <div className="subtitle" style={{ marginTop: 6 }}>
            Each open pull request from this repository gets its own temporary deployment, removed when it closes.
          </div>
        </div>
        <button className={`btn ${enabled ? "secondary" : ""}`} disabled={busy} onClick={toggle}>
          {busy ? "Saving…" : enabled ? "Turn off" : "Turn on"}
        </button>
      </div>

      {info && <div className="inline-info">{info}</div>}
      {error && <div className="inline-error">{error}</div>}

      {previews.length === 0 ? (
        <div className="empty-state">
          {enabled ? "No previews yet. Open a pull request to create one." : "Previews are off."}
        </div>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Pull request</th>
              <th>Branch</th>
              <th>Commit</th>
              <th>Status</th>
              <th>Address</th>
              <th>Updated</th>
            </tr>
          </thead>
          <tbody>
            {previews.map((p) => {
              const status = statusOf(p);
              return (
                <tr key={p.id}>
                  <td className="repo-name">
                    <a href={`https://github.com/${fullName}/pull/${p.pr_number}`} target="_blank" rel="noreferrer">
                      #{p.pr_number}
                    </a>
                  </td>
                  <td>{p.branch}</td>
                  <td><span className="commit-sha">{p.head_sha.slice(0, 7)}</span></td>
                  <td><span className={`badge ${status}`}>{status}</span></td>
                  <td>
                    {status === "running" ? (
                      <a className="preview-url" href={`http://${p.name}.localhost:9000`} target="_blank" rel="noreferrer">
                        {p.name}.localhost:9000
                      </a>
                    ) : (
                      <span className="preview-url">—</span>
                    )}
                  </td>
                  <td>{new Date(p.updated_at.replace(" ", "T") + "Z").toLocaleString()}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <div className="hint">
        Only pull requests from this repository get previews, not forks. Previews never receive production
        environment variables, and a project can have at most 5 open previews at a time.
      </div>
    </div>
  );
}