import express, { Router } from "express";
import { requireAuth } from "./auth.js";
import { env } from "../env.js";
import { decrypt } from "../crypto.js";
import {
  getUserTokenEnc,
  createProject,
  getProjectByRepoId,
  getProjectsByUser,
} from "../store/store.js";
import { getRepoById, upsertWebhook } from "../github.js";

export const projectsRouter = Router();

function slugify(fullName: string): string {
  return fullName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50);
}

projectsRouter.get("/api/projects", requireAuth, (req, res) => {
  res.json(getProjectsByUser(req.user!.id));
});

projectsRouter.post("/api/projects", requireAuth, express.json(), async (req, res) => {
  const githubRepoId = Number(req.body?.githubRepoId);
  if (!Number.isInteger(githubRepoId)) {
    res.status(400).json({ error: "githubRepoId is required" });
    return;
  }
  if (getProjectByRepoId(githubRepoId)) {
    res.status(409).json({ error: "This repository is already added" });
    return;
  }

  const enc = getUserTokenEnc(req.user!.id);
  if (!enc) {
    res.status(401).json({ error: "Please log in again to grant repository access", reauth: true });
    return;
  }

  try {
    const token = decrypt(enc);

    // Re-fetch with the user's own token rather than trusting client-sent repo data
    const repo = await getRepoById(token, githubRepoId);
    if (!repo.permissions?.admin) {
      res.status(403).json({ error: "You need admin access on that repository to add it" });
      return;
    }

    const hookId = await upsertWebhook(
      token,
      repo.full_name,
      `${env("WEBHOOK_BASE_URL")}/webhook`,
      env("WEBHOOK_SECRET")
    );

    const project = createProject({
      userId: req.user!.id,
      githubRepoId: repo.id,
      fullName: repo.full_name,
      slug: slugify(repo.full_name),
      cloneUrl: repo.clone_url,
      branch: repo.default_branch,
      webhookId: hookId,
    });
    res.status(201).json(project);
  } catch (err: any) {
    console.error("[projects] add failed:", err.message);
    res.status(502).json({ error: err.message });
  }
});