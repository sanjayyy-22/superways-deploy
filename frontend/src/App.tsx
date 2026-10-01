import { useEffect, useState, useRef } from "react";
import "./App.css";

interface Deployment {
  id: number;
  repo_name: string;
  commit_sha: string;
  host_port: number;
  status: string;
  created_at: string;
}

function App() {
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [logs, setLogs] = useState<string>("");
  const [activeRepo, setActiveRepo] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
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
    <div className="app">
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
                    {d.status === "running" && (
                      <button
                        className={`btn ${activeRepo === d.repo_name ? "active" : ""}`}
                        onClick={() => streamLogs(d.repo_name)}
                      >
                        {activeRepo === d.repo_name ? "Streaming" : "View Logs"}
                      </button>
                    )}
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
    </div>
  );
}

export default App;