import { getProjectBySlug, getPreview, countOpenPreviews, upsertPreview, } from "../store/store.js";
import { buildQueue } from "../worker/queue.js";
import { requestPreviewTeardown } from "../preview.js";
const MAX_OPEN_PREVIEWS = 5;
const BUILD_ACTIONS = ["opened", "reopened", "synchronize"];
export async function handlePullRequestEvent(project, payload) {
    const action = String(payload.action);
    const pr = payload.pull_request;
    if (action === "closed") {
        const existing = pr ? getPreview(project.id, pr.number) : undefined;
        if (!existing || existing.state !== "open")
            return "No open preview for this pull request";
        await requestPreviewTeardown(existing);
        return `Preview removal queued: ${existing.name}`;
    }
    if (!project.previews_enabled)
        return "Previews are off for this project";
    if (!BUILD_ACTIONS.includes(action))
        return `Ignored pull_request action: ${action}`;
    // a fork's author could otherwise run arbitrary code on this host just by opening a PR
    if (!pr?.head?.repo || pr.head.repo.id !== payload.repository.id) {
        return "Ignored: pull requests from forks don't get previews";
    }
    const name = `${project.slug}-pr-${pr.number}`;
    // a preview must never take over another project's container or subdomain
    if (getProjectBySlug(name))
        return `Ignored: ${name} collides with an existing project`;
    const existing = getPreview(project.id, pr.number);
    if ((!existing || existing.state !== "open") && countOpenPreviews(project.id) >= MAX_OPEN_PREVIEWS) {
        return `Skipped: this project already has ${MAX_OPEN_PREVIEWS} open previews`;
    }
    const branch = String(pr.head.ref);
    const headSha = String(pr.head.sha);
    upsertPreview({ projectId: project.id, prNumber: pr.number, name, branch, headSha });
    await buildQueue.add("build", {
        projectId: project.id,
        repoUrl: project.clone_url,
        branch,
        commitSha: headSha,
        repoName: name, // a separate name gives the preview its own container, image, lock, and subdomain
        source: "preview",
    });
    return `Preview queued: ${name} at ${headSha.slice(0, 7)}`;
}
//# sourceMappingURL=pull-request.js.map