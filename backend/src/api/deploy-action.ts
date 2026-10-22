import Docker from "dockerode";
import { getDeployment, getProject } from "../store/store.js";   // add to your existing store import
import { buildQueue } from "../worker/queue.js";
import { requireAuth } from "./auth.js";
import express from "express";

const docker = new Docker();

export const deployActionsRouter = express.Router();

deployActionsRouter.post("/api/deployments/:id/rollback", requireAuth, async (req, res) => {
  const deployment = getDeployment(Number(req.params.id));
  const project = deployment?.project_id ? getProject(deployment.project_id) : undefined;
  if (!deployment || !project || project.user_id !== req.user!.id) {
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
  } catch {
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