import { Router } from "express";
import { requireAuth } from "./auth.js";
import { getProject, getBuildsByProject } from "../store/store.js";

export const buildsRouter = Router();

buildsRouter.get("/api/projects/:id/builds", requireAuth, (req, res) => {
  const project = getProject(Number(req.params.id));
  // someone else's project gets the same 404 as a missing one
  if (!project || project.user_id !== req.user!.id) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  res.json(getBuildsByProject(project.id));
});