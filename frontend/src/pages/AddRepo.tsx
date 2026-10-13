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
  const [filter, setFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/repos")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
        setRepos(data);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  const visible = repos.filter((r) =>
    r.full_name.toLowerCase().includes(filter.toLowerCase())
  );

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
                <th>Description</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.id}>
                  <td className="repo-name">{r.full_name}</td>
                  <td><span className="commit-sha">{r.private ? "private" : "public"}</span></td>
                  <td>{r.default_branch}</td>
                  <td>{r.description ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}