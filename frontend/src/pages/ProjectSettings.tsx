import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import PreviewsCard from "./PreviewsCard";
import RuntimeCard from "./RuntimeCard";

interface Project {
  id: number;
  full_name: string;
  slug: string;
  branch: string;
  app_port: number;
  previews_enabled: number;
}
interface EnvKey {
  key: string;
  updated_at: string;
}

export default function ProjectSettings() {
  const { id } = useParams();
  const [project, setProject] = useState<Project | null>(null);
  const [vars, setVars] = useState<EnvKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [pendingDeploy, setPendingDeploy] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const valueRef = useRef<HTMLInputElement>(null);

  async function loadVars() {
    const res = await fetch(`/api/projects/${id}/env`);
    if (res.ok) setVars(await res.json());
  }

  useEffect(() => {
    Promise.all([fetch("/api/projects"), fetch(`/api/projects/${id}/env`)])
      .then(async ([projRes, envRes]) => {
        if (projRes.ok) {
          const projects: Project[] = await projRes.json();
          setProject(projects.find((p) => String(p.id) === id) ?? null);
        }
        if (envRes.ok) setVars(await envRes.json());
      })
      .finally(() => setLoading(false));
  }, [id]);

  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setInfo(null);
    try {
      const res = await fetch(`/api/projects/${id}/env`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: key.trim(), value }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
      setKey("");
      setValue("");
      setPendingDeploy(true);
      await loadVars();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function remove(k: string) {
    if (!window.confirm(`Delete ${k}? It will be missing from the next deploy.`)) return;
    setError(null);
    setInfo(null);
    const res = await fetch(`/api/projects/${id}/env/${encodeURIComponent(k)}`, { method: "DELETE" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? `Request failed (${res.status})`);
      return;
    }
    setPendingDeploy(true);
    await loadVars();
  }

  function edit(k: string) {
    setKey(k);
    setValue("");
    valueRef.current?.focus();
  }

  async function deployNow() {
    setDeploying(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${id}/deploy`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
      setPendingDeploy(false);
      setInfo(`Deploy queued at ${String(data.commitSha).slice(0, 7)}. Follow it on the Deployments page.`);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setDeploying(false);
    }
  }

  if (loading) return <div className="page-loading">Loading…</div>;
  if (!project) {
    return (
      <div className="empty-state">
        Project not found. <Link to="/projects">Back to projects</Link>
      </div>
    );
  }

  return (
    <>
      <div className="app-header">
        <div>
          <Link className="back-link" to="/projects">← Projects</Link>
          <h1>{project.full_name}</h1>
          <div className="subtitle">Environment variables</div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">Variables</div>

        {pendingDeploy && (
          <div className="banner">
            <span>Changes apply on the next deploy. Running containers keep the values they started with.</span>
            <button className="btn" disabled={deploying} onClick={deployNow}>
              {deploying ? "Queuing…" : "Deploy now"}
            </button>
          </div>
        )}
        {info && <div className="inline-info">{info}</div>}
        {error && <div className="inline-error">{error}</div>}

        <form className="env-form" onSubmit={save}>
          <input
            placeholder="KEY"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
          <input
            ref={valueRef}
            type="password"
            placeholder="value"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            autoComplete="new-password"
          />
          <button className="btn" type="submit" disabled={saving || !key.trim()}>
            {saving ? "Saving…" : "Save"}
          </button>
        </form>

        {vars.length === 0 ? (
          <div className="empty-state">No variables yet.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Key</th>
                <th>Value</th>
                <th>Updated</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {vars.map((v) => (
                <tr key={v.key}>
                  <td className="repo-name">{v.key}</td>
                  <td>••••••••</td>
                  <td>{new Date(v.updated_at.replace(" ", "T") + "Z").toLocaleString()}</td>
                  <td>
                    <div className="actions">
                      <button className="btn secondary" onClick={() => edit(v.key)}>Update</button>
                      <button className="btn danger" onClick={() => remove(v.key)}>Delete</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <RuntimeCard projectId={project.id} initialPort={project.app_port} />
        <div className="hint">
          Values are encrypted and can't be viewed after saving. <code>PORT</code> is set by
          superways-deploy and can't be overridden.
        </div>
        <PreviewsCard projectId={project.id} fullName={project.full_name} initialEnabled={!!project.previews_enabled} />
      </div>
    </>
  );
}