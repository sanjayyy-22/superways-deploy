import { closePreview } from "./store/store.js";
import { buildQueue } from "./worker/queue.js";
// Marks the preview closed right away (this frees its slot in the cap) and queues the container
// removal. The removal runs in the worker, so it takes the same per-name lock as builds.
export async function requestPreviewTeardown(preview) {
    closePreview(preview.id);
    await buildQueue.add("teardown", { projectId: preview.project_id, repoName: preview.name });
}
//# sourceMappingURL=preview.js.map