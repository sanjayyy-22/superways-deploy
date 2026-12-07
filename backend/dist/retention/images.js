import Docker from "dockerode";
import { getAllDeployments, getPreviewByName, hasBuildInProgress } from "../store/store.js";
const docker = new Docker();
export async function planImagePrune(opts) {
    if (hasBuildInProgress())
        return { skipped: "a build is in progress", plans: [] };
    const deployments = [...getAllDeployments()].sort((a, b) => b.id - a.id); // newest first
    // image tags that must stay, and why
    const keep = new Map();
    for (const d of deployments) {
        if (d.status === "running")
            keep.set(d.image_tag, "running deployment");
    }
    const rollbackTags = new Map();
    for (const d of deployments) {
        if (d.status !== "replaced" || keep.has(d.image_tag))
            continue;
        if (getPreviewByName(d.repo_name)?.state === "closed")
            continue; // closed PR: nothing rolls back to it
        const tags = rollbackTags.get(d.repo_name) ?? new Set();
        if (tags.size < opts.keepRollbacks && !tags.has(d.image_tag)) {
            tags.add(d.image_tag);
            keep.set(d.image_tag, `one of the newest ${opts.keepRollbacks} rollback targets`);
        }
        rollbackTags.set(d.repo_name, tags);
    }
    const referenced = new Set(deployments.map((d) => d.image_tag));
    const [images, containers] = await Promise.all([
        docker.listImages(),
        docker.listContainers({ all: true }),
    ]);
    const inUse = new Set(containers.map((c) => c.ImageID));
    const nowSeconds = Date.now() / 1000;
    const plans = [];
    for (const img of images) {
        const tags = (img.RepoTags ?? []).filter((t) => t.startsWith("krane/"));
        if (tags.length === 0)
            continue; // not built by this platform: never touched
        const ageMinutes = Math.floor((nowSeconds - img.Created) / 60);
        const keptReason = tags.map((t) => keep.get(t)).find(Boolean);
        let action = "remove";
        let reason = tags.some((t) => referenced.has(t))
            ? "older deployment, outside the rollback window"
            : "no deployment references it";
        if (inUse.has(img.Id)) {
            action = "keep";
            reason = "used by a container";
        }
        else if (keptReason) {
            action = "keep";
            reason = keptReason;
        }
        else if (ageMinutes < opts.graceMinutes) {
            action = "keep";
            reason = `younger than ${opts.graceMinutes} min`;
        }
        plans.push({
            tags,
            imageId: img.Id,
            sizeMb: Math.round(img.Size / 1048576),
            ageMinutes,
            action,
            reason,
        });
    }
    return { plans };
}
export async function applyImagePrune(plans) {
    let removed = 0;
    const failed = [];
    for (const p of plans.filter((x) => x.action === "remove")) {
        for (const tag of p.tags) {
            try {
                await docker.getImage(tag).remove({ force: false }); // never force: Docker refuses if anything still uses it
                removed++;
            }
            catch (err) {
                if (err.statusCode !== 404)
                    failed.push(`${tag}: ${err.message}`);
            }
        }
    }
    return { removed, failed };
}
//# sourceMappingURL=images.js.map