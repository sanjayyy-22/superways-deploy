const API = "https://api.github.com";

export interface GhRepo {
  id: number;
  full_name: string;
  private: boolean;
  default_branch: string;
  clone_url: string;
  description: string | null;
  permissions?: { admin: boolean };
}

export async function listRepos(token: string) {
  const res = await fetch(
    `${API}/user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "superways-deploy",
      },
    }
  );
  if (!res.ok) throw new Error(`GitHub repo list failed (${res.status})`);

  const repos = (await res.json()) as GhRepo[];
  // keep only repos where you can manage webhooks, and return only the fields the UI needs
  return repos
    .filter((r) => r.permissions?.admin)
    .map((r) => ({
      id: r.id,
      full_name: r.full_name,
      private: r.private,
      default_branch: r.default_branch,
      clone_url: r.clone_url,
      description: r.description,
    }));
}