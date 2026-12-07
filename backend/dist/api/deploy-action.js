import express from "express";
import Docker from "dockerode";
import { requireAuth } from "./auth.js";
import { decrypt } from "../crypto.js";
import { getProject, getDeployment, getUserTokenEnc } from "../store/store.js";
import { getBranchHeadSha } from "../github.js";
import { buildQueue } from "../worker/queue.js";
const docker = new Docker();
export const deployActionsRouter = express.Router();
// Deploy now: build the latest commit on the project's branch
deployActionsRouter.post("/api/projects/:id/deploy", requireAuth, async (req, res) => {
    const project = getProject(Number(req.params.id));
    // someone else's project gets the same 404 as a missing one
    if (!project || project.user_id !== req.user.id) {
        res.status(404).json({ error: "Project not found" });
        return;
    }
    const enc = getUserTokenEnc(req.user.id);
    if (!enc) {
        res.status(401).json({ error: "Please log in again to grant repository access", reauth: true });
        return;
    }
    try {
        const commitSha = await getBranchHeadSha(decrypt(enc), project.full_name, project.branch);
        const job = await buildQueue.add("build", {
            projectId: project.id,
            repoUrl: project.clone_url,
            branch: project.branch,
            commitSha,
            repoName: project.slug,
            source: "manual",
        });
        res.status(202).json({ jobId: job.id, commitSha });
    }
    catch (err) {
        console.error("[deploy] manual deploy failed:", err.message);
        res.status(502).json({ error: err.message });
    }
});
// Rollback: restart a previously live deployment from its existing image
deployActionsRouter.post("/api/deployments/:id/rollback", requireAuth, async (req, res) => {
    const deployment = getDeployment(Number(req.params.id));
    const project = deployment?.project_id ? getProject(deployment.project_id) : undefined;
    if (!deployment || !project || project.user_id !== req.user.id) {
        res.status(404).json({ error: "Deployment not found" });
        return;
    }
    if (deployment.status !== "replaced") {
        res.status(409).json({ error: "Only a previously live deployment can be rolled back to" });
        return;
    }
    // fail fast if the image is gone, rather than queueing a job that can only fail
    try {
        await docker.getImage(deployment.image_tag).inspect();
    }
    catch {
        res.status(409).json({
            error: `The image for this deployment (${deployment.image_tag}) no longer exists, so it can't be rolled back`,
        });
        return;
    }
    const job = await buildQueue.add("rollback", {
        projectId: project.id,
        deploymentId: deployment.id,
        repoName: project.slug,
    });
    res.status(202).json({ jobId: job.id, commitSha: deployment.commit_sha });
});
//# sourceMappingURL=deploy-action.js.map