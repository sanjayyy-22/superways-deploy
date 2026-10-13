import { Router } from "express";
import { requireAuth } from "./auth.js";
import { getProjectsByUser } from "../store/store.js";

export const projectsRouter = Router();

projectsRouter.get("/api/projects", requireAuth, (req, res) => {
  res.json(getProjectsByUser(req.user!.id));
});