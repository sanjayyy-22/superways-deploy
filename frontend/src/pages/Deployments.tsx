import { useEffect, useState, useRef } from "react";

interface Deployment {
  id: number;
  repo_name: string;
  commit_sha: string;
  host_port: number;
  status: string;
  created_at: string;
}

function Deployments() {
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [logs, setLogs] = useState<string>("");
  const [activeRepo, setActiveRepo] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [rollingBack, setRollingBack] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);
  const esRef = useRef<EventSource | null>(null);
  const logsEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const fetchDeployments = async () => {
      const res = await fetch("/api/deployments");
      setDeployments(await res.json());
    };
    fetchDeployments();
    const interval = setInterval(fetchDeployments, 5000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs]);

  async function rollback(d: Deployment) {
    if (!window.confirm(`Roll back ${d.repo_name} to commit ${d.commit_sha.slice(0, 7)}? The live deployment will be replaced.`)) return;

    setRollingBack(d.id);
    setNotice(null);
    try {
      const res = await fetch(`/api/deployments/${d.id}/rollback`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
      setNotice({ ok: true, text: `Rollback to ${d.commit_sha.slice(0, 7)} queued. The new deployment will appear here in a few seconds.` });
    } catch (err: any) {
      setNotice({ ok: false, text: err.message });
    } finally {
      setRollingBack(null);
    }
  }

  function streamLogs(repoName: string) {
    esRef.current?.close();
    setLogs("");
    setActiveRepo(repoName);
    setConnected(false);

    const es = new EventSource(`/logs?repoName=${repoName}`);
    esRef.current = es;

    es.onopen = () => setConnected(true);

    es.onmessage = (event) => {
      const text = JSON.parse(event.data);
      setLogs((prev) => prev + text);
    };

    es.onerror = () => {
      setConnected(false);
      setLogs((prev) => prev + "\n[connection closed]\n");
      es.close();
    };
  }

  const formatDate = (iso: string) =>
    new Date(iso.replace(" ", "T") + "Z").toLocaleString();

  return (
    <>
      <div className="app-header">
        <div>
          <h1>Deployments</h1>
          <div className="subtitle">superways-deploy</div>
        </div>
        <div className="refresh-indicator">
          <span className="dot" />
          Auto-refreshing
        </div>
      </div>

      <div className="card">
        <div className="card-header">All Deployments</div>
        {notice && <div className={notice.ok ? "inline-info" : "inline-error"}>{notice.text}</div>}
        {deployments.length === 0 ? (
          <div className="empty-state">No deployments yet — push to your repo to get started.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Repository</th>
                <th>Commit</th>
                <th>Port</th>
                <th>Status</th>
                <th>Deployed</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {deployments.map((d) => (
                <tr key={d.id}>
                  <td className="repo-name">{d.repo_name}</td>
                  <td><span className="commit-sha">{d.commit_sha.slice(0, 7)}</span></td>
                  <td>{d.host_port}</td>
                  <td><span className={`badge ${d.status}`}>{d.status}</span></td>
                  <td>{formatDate(d.created_at)}</td>
                  <td>
                    <div className="actions">
                      {d.status === "running" && (
                        <button
                          className={`btn ${activeRepo === d.repo_name ? "active" : ""}`}
                          onClick={() => streamLogs(d.repo_name)}
                        >
                          {activeRepo === d.repo_name ? "Streaming" : "View Logs"}
                        </button>
                      )}
                      {d.status === "replaced" && (
                        <button
                          className="btn secondary"
                          disabled={rollingBack !== null}
                          onClick={() => rollback(d)}
                        >
                          {rollingBack === d.id ? "Queuing…" : "Rollback"}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <div className="card-header logs-header">
          <span>Live Logs {activeRepo && `— ${activeRepo}`}</span>
          {activeRepo && (
            <span className="logs-status">{connected ? "🟢 connected" : "⚪ disconnected"}</span>
          )}
        </div>
        <div className={`logs-panel ${!logs ? "empty" : ""}`}>
          {logs || "Select a deployment above to stream its logs."}
          <div ref={logsEndRef} />
        </div>
      </div>
    </>
  );
}

export default Deployments;