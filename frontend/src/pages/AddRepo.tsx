import { useEffect, useState } from "react";

interface Repo {
  id: number;
  full_name: string;
  private: boolean;
  default_branch: string;
  description: string | null;
}

export default function AddRepo() {
  const [repos, setRepos] = useState<Repo[]>([]);
  const [addedIds, setAddedIds] = useState<Set<number>>(new Set());
  const [filter, setFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<number | null>(null);
  const [addError, setAddError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([fetch("/api/repos"), fetch("/api/projects")])
      .then(async ([reposRes, projectsRes]) => {
        const repoData = await reposRes.json();
        if (!reposRes.ok) throw new Error(repoData.error ?? `Request failed (${reposRes.status})`);
        const projectData = projectsRes.ok ? await projectsRes.json() : [];
        setRepos(repoData);
        setAddedIds(new Set((projectData as { github_repo_id: number }[]).map((p) => p.github_repo_id)));
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  async function addRepo(repo: Repo) {
    setAdding(repo.id);
    setAddError(null);
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ githubRepoId: repo.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
      setAddedIds((prev) => new Set(prev).add(repo.id));
    } catch (err: any) {
      setAddError(`${repo.full_name}: ${ (err as Error).message }`);
    } finally {
      setAdding(null);
    }
  }

  const visible = repos.filter((r) => r.full_name.toLowerCase().includes(filter.toLowerCase()));

  return (
    <>
      <div className="app-header">
        <div>
          <h1>Add repository</h1>
          <div className="subtitle">Repositories you can deploy</div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">Your repositories</div>
        <div className="repo-filter">
          <input
            placeholder="Filter repositories…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
        {addError && <div className="inline-error">{addError}</div>}

        {loading ? (
          <div className="empty-state">Loading…</div>
        ) : error ? (
          <div className="empty-state">{error}</div>
        ) : visible.length === 0 ? (
          <div className="empty-state">No repositories found.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Repository</th>
                <th>Visibility</th>
                <th>Default branch</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.id}>
                  <td className="repo-name">{r.full_name}</td>
                  <td><span className="commit-sha">{r.private ? "private" : "public"}</span></td>
                  <td>{r.default_branch}</td>
                  <td>
                    {addedIds.has(r.id) ? (
                      <span className="badge running">Added</span>
                    ) : (
                      <button className="btn" disabled={adding !== null} onClick={() => addRepo(r)}>
                        {adding === r.id ? "Adding…" : "Add"}
                      </button>
                    )}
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