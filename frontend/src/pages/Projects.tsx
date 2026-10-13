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

  useEffect(() => {
    fetch("/api/projects")
      .then((res) => (res.ok ? res.json() : []))
      .then(setProjects)
      .finally(() => setLoading(false));
  }, []);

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
              </tr>
            </thead>
            <tbody>
              {projects.map((p) => (
                <tr key={p.id}>
                  <td className="repo-name">{p.full_name}</td>
                  <td><span className="commit-sha">{p.branch}</span></td>
                  <td>{p.slug}</td>
                  <td>{new Date(p.created_at.replace(" ", "T") + "Z").toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}