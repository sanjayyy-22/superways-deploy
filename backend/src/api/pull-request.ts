import {
  getProjectBySlug, getPreview, countOpenPreviews, upsertPreview, type Project,
} from "../store/store.js";
import { buildQueue } from "../worker/queue.js";

const MAX_OPEN_PREVIEWS = 5;
const BUILD_ACTIONS = ["opened", "reopened", "synchronize"];

// Returns a short message describing the decision. It becomes the webhook response body, so
// GitHub's "Recent Deliveries" page shows exactly why a PR did or didn't get a preview.
export async function handlePullRequestEvent(project: Project, payload: any): Promise<string> {
  if (!project.previews_enabled) return "Previews are off for this project";

  const action = String(payload.action);
  if (!BUILD_ACTIONS.includes(action)) return `Ignored pull_request action: ${action}`;

  const pr = payload.pull_request;
  // a fork's author could otherwise run arbitrary code on this host just by opening a PR
  if (!pr?.head?.repo || pr.head.repo.id !== payload.repository.id) {
    return "Ignored: pull requests from forks don't get previews";
  }

  const name = `${project.slug}-pr-${pr.number}`;
  // a preview must never take over another project's container or subdomain
  if (getProjectBySlug(name)) return `Ignored: ${name} collides with an existing project`;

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