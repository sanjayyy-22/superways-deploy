const API = "https://api.github.com";
export async function listRepos(token) {
    const res = await fetch(`${API}/user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member`, {
        headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/vnd.github+json",
            "User-Agent": "superways-deploy",
        },
    });
    if (!res.ok)
        throw new Error(`GitHub repo list failed (${res.status})`);
    const repos = (await res.json());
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
function ghFetch(token, path, init = {}) {
    return fetch(`${API}${path}`, {
        ...init,
        headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/vnd.github+json",
            "User-Agent": "superways-deploy",
            ...(init.body ? { "Content-Type": "application/json" } : {}),
        },
    });
}
export async function getRepoById(token, id) {
    const res = await ghFetch(token, `/repositories/${id}`);
    if (!res.ok)
        throw new Error(`Could not access that repository (${res.status})`);
    return (await res.json());
}
export async function upsertWebhook(token, fullName, url, secret) {
    const desired = {
        events: ["push"],
        active: true,
        config: { url, content_type: "json", secret },
    };
    // Reuse a hook that already points at our URL instead of failing with a 422
    const listRes = await ghFetch(token, `/repos/${fullName}/hooks?per_page=100`);
    if (!listRes.ok)
        throw new Error(`Could not list webhooks (${listRes.status}): ${await listRes.text()}`);
    const hooks = (await listRes.json());
    const existing = hooks.find((h) => h.config?.url === url);
    if (existing) {
        const res = await ghFetch(token, `/repos/${fullName}/hooks/${existing.id}`, {
            method: "PATCH",
            body: JSON.stringify(desired),
        });
        if (!res.ok)
            throw new Error(`Could not update existing webhook (${res.status}): ${await res.text()}`);
        return existing.id;
    }
    const res = await ghFetch(token, `/repos/${fullName}/hooks`, {
        method: "POST",
        body: JSON.stringify({ name: "web", ...desired }),
    });
    if (!res.ok)
        throw new Error(`Webhook creation failed (${res.status}): ${await res.text()}`);
    return (await res.json()).id;
}
export async function deleteWebhook(token, fullName, hookId) {
    const res = await ghFetch(token, `/repos/${fullName}/hooks/${hookId}`, { method: "DELETE" });
    if (!res.ok && res.status !== 404) {
        throw new Error(`Webhook deletion failed (${res.status}): ${await res.text()}`);
    }
}
export async function getBranchHeadSha(token, fullName, branch) {
    // encode each path segment but keep the slashes, so branches like feature/x work
    const ref = branch.split("/").map(encodeURIComponent).join("/");
    const res = await ghFetch(token, `/repos/${fullName}/commits/${ref}`);
    if (!res.ok)
        throw new Error(`Could not read branch "${branch}" (${res.status}): ${await res.text()}`);
    return (await res.json()).sha;
}
export async function setWebhookEvents(token, fullName, hookId, events) {
    const res = await ghFetch(token, `/repos/${fullName}/hooks/${hookId}`, {
        method: "PATCH",
        body: JSON.stringify({ events }),
    });
    if (!res.ok)
        throw new Error(`Could not update webhook events (${res.status}): ${await res.text()}`);
}
//# sourceMappingURL=github.js.map