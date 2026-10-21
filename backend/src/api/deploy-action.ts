import { Router } from "express";
import { requireAuth } from "./auth.js";
import { decrypt } from "../crypto.js";
import { getProject, getUserTokenEnc } from "../store/store.js";
import { getBranchHeadSha } from "../github.js";
import { buildQueue } from "../worker/queue.js";

export const deployActionsRouter = Router();

deployActionsRouter.post("/api/projects/:id/deploy", requireAuth, async (req, res) => {
  const project = getProject(Number(req.params.id));
  // someone else's project gets the same 404 as a missing one
  if (!project || project.user_id !== req.user!.id) {
    res.status(404).json({ error: "Project not found" });
    return;
  }

  const enc = getUserTokenEnc(req.user!.id);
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
    });
    res.status(202).json({ jobId: job.id, commitSha });
  } catch (err: any) {
    console.error("[deploy] manual deploy failed:", err.message);
    res.status(502).json({ error: err.message });
  }
});