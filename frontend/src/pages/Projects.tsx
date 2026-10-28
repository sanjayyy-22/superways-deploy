import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

interface Project {
  id: number;
  full_name: string;
  slug: string;
  branch: string;
  created_at: string;
}

export default function Projects() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [removing, setRemoving] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [deploying, setDeploying] = useState<number | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/projects")
      .then((res) => (res.ok ? res.json() : []))
      .then(setProjects)
      .finally(() => setLoading(false));
  }, []);

  async function deployNow(p: Project) {
    setDeploying(p.id);
    setNotice(null);
    setInfo(null);
    try {
      const res = await fetch(`/api/projects/${p.id}/deploy`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
      setInfo(`Deploy queued for ${p.full_name} at ${String(data.commitSha).slice(0, 7)}. It will show up on the Deployments page when the build finishes.`);
    } catch (err: any) {
      setNotice(err.message);
    } finally {
      setDeploying(null);
    }
  }

  async function removeProject(p: Project) {
    if (!window.confirm(`Remove ${p.full_name}? This stops its running container and deletes its webhook.`)) return;

    setRemoving(p.id);
    setNotice(null);
    try {
      const res = await fetch(`/api/projects/${p.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
      setProjects((prev) => prev.filter((x) => x.id !== p.id));
      if (!data.webhookRemoved) {
        setNotice(`${p.full_name} was removed, but its webhook could not be deleted. Remove it in the repo's Settings → Webhooks.`);
      }
    } catch (err: any) {
      setNotice(err.message);
    } finally {
      setRemoving(null);
    }
  }

  return (
    <>
      <div className="app-header">
        <div>
          <h1>Projects</h1>
          <div className="subtitle">Repositories connected to superways-deploy</div>
        </div>
        <Link className="btn" to="/repos">Add repository</Link>
      </div>

      <div className="card">
        <div className="card-header">Connected repositories</div>
        {notice && <div className="inline-error">{notice}</div>}
        {info && <div className="inline-info">{info}</div>}
        {loading ? (
          <div className="empty-state">Loading…</div>
        ) : projects.length === 0 ? (
          <div className="empty-state">No projects yet. Add a repository to get started.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Repository</th>
                <th>Deploys from</th>
                <th>Slug</th>
                <th>Added</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {projects.map((p) => (
                <tr key={p.id}>
                  <td className="repo-name">{p.full_name}</td>
                  <td><span className="commit-sha">{p.branch}</span></td>
                  <td>{p.slug}</td>
                  <td>{new Date(p.created_at.replace(" ", "T") + "Z").toLocaleDateString()}</td>
                  <td>
                    <div className="actions">
                      <Link className="btn secondary" to={`/projects/${p.id}/builds`}>Builds</Link>
                      <Link className="btn secondary" to={`/projects/${p.id}/settings`}>Settings</Link>
                      <button className="btn" disabled={deploying !== null || removing !== null} onClick={() => deployNow(p)}>
                        {deploying === p.id ? "Queuing…" : "Deploy now"}
                      </button>
                      <button className="btn danger" disabled={removing !== null || deploying !== null} onClick={() => removeProject(p)}>
                        {removing === p.id ? "Removing…" : "Remove"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}