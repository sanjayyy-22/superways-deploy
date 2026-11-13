import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";

interface Build {
  id: number;
  source: string;
  status: string;
  commit_sha: string;
  error: string | null;
  created_at: string;
  finished_at: string | null;
}

const IN_PROGRESS = ["queued", "cloning", "building", "starting"];

const parseDate = (s: string) => new Date(s.replace(" ", "T") + "Z");

function duration(b: Build): string {
  if (!b.finished_at) return IN_PROGRESS.includes(b.status) ? "running…" : "";
  const secs = Math.max(
    0,
    Math.round((parseDate(b.finished_at).getTime() - parseDate(b.created_at).getTime()) / 1000)
  );
  return secs < 60 ? `${secs}s` : `${Math.floor(secs / 60)}m ${secs % 60}s`;
}

async function readJson(res: Response) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { error: `Unexpected response from the server (${res.status}). Check the backend terminal.` };
  }
}

export default function ProjectBuilds() {
  const { id } = useParams();
  const [name, setName] = useState("");
  const [builds, setBuilds] = useState<Build[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [log, setLog] = useState("");
  const [logStatus, setLogStatus] = useState<string | null>(null);
  const [pruned, setPruned] = useState(false);
  const logEndRef = useRef<HTMLDivElement>(null);

  // project name for the heading
  useEffect(() => {
    fetch("/api/projects")
      .then((r) => (r.ok ? r.json() : []))
      .then((ps: { id: number; full_name: string }[]) => {
        setName(ps.find((p) => String(p.id) === id)?.full_name ?? "");
      });
  }, [id]);

  // build list, refreshed every 3 seconds
  useEffect(() => {
    let stopped = false;
    async function load() {
      const res = await fetch(`/api/projects/${id}/builds`);
      const data = await readJson(res);
      if (stopped) return;
      if (res.ok) {
        setError(null);
        setBuilds(data);
      } else {
        setError(data.error ?? `Request failed (${res.status})`);
      }
      setLoading(false);
    }
    load();
    const timer = setInterval(load, 3000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [id]);

  // open the newest build the first time the list loads
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (selected === null && builds.length > 0) setSelected(builds[0].id);
  }, [builds, selected]);

  // log of the selected build; keep polling only while it is still running
  useEffect(() => {
    if (selected === null) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;

    async function load() {
      const res = await fetch(`/api/builds/${selected}/logs`);
      const data = await readJson(res);
      if (stopped) return;
      if (res.ok) {
        setLog(data.log);
        setLogStatus(data.status);
        setPruned(!!data.pruned);
        if (IN_PROGRESS.includes(data.status)) timer = setTimeout(load, 2000);
      } else {
        setLog(data.error ?? `Request failed (${res.status})`);
      }
    }

    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLog("");
    setLogStatus(null);
    setPruned(false);
    load();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [selected]);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [log]);

  return (
    <>
      <div className="app-header">
        <div>
          <Link className="back-link" to="/projects">← Projects</Link>
          <h1>{name || "Builds"}</h1>
          <div className="subtitle">Builds</div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">Recent builds</div>
        {error && <div className="inline-error">{error}</div>}
        {loading ? (
          <div className="empty-state">Loading…</div>
        ) : builds.length === 0 ? (
          <div className="empty-state">No builds yet. Push to the repo or click Deploy now.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Build</th>
                <th>Source</th>
                <th>Commit</th>
                <th>Status</th>
                <th>Duration</th>
                <th>Started</th>
              </tr>
            </thead>
            <tbody>
              {builds.map((b) => (
                <tr
                  key={b.id}
                  className={`clickable ${selected === b.id ? "selected" : ""}`}
                  onClick={() => setSelected(b.id)}
                >
                  <td>#{b.id}</td>
                  <td>
                    <span className={`commit-sha ${b.source === "rollback" ? "rollback" : ""}`}>{b.source}</span>
                  </td>
                  <td><span className="commit-sha">{b.commit_sha.slice(0, 7)}</span></td>
                  <td><span className={`badge ${b.status}`}>{b.status}</span></td>
                  <td>{duration(b)}</td>
                  <td>{parseDate(b.created_at).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <div className="card-header logs-header">
          <span>Build log {selected !== null && `— #${selected}`}</span>
          {logStatus && <span className="logs-status">{logStatus}</span>}
        </div>
        <div className={`logs-panel ${!log ? "empty" : ""}`}>
          {log ||
            (selected === null
              ? "Select a build above to see its log."
              : pruned
                ? "The log for this build was removed to save space. Only the newest builds per project keep their logs."
                : "No log output for this build.")}
          <div ref={logEndRef} />
        </div>
      </div>
    </>
  );
}