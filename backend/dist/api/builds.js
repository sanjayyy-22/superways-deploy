import { Router } from "express";
import { requireAuth } from "./auth.js";
import { getProject, getBuildsByProject, getBuild, getBuildLog } from "../store/store.js";
export const buildsRouter = Router();
buildsRouter.get("/api/projects/:id/builds", requireAuth, (req, res) => {
    const project = getProject(Number(req.params.id));
    // someone else's project gets the same 404 as a missing one
    if (!project || project.user_id !== req.user.id) {
        res.status(404).json({ error: "Project not found" });
        return;
    }
    res.json(getBuildsByProject(project.id));
});
buildsRouter.get("/api/builds/:id/logs", requireAuth, (req, res) => {
    const build = getBuild(Number(req.params.id));
    const project = build ? getProject(build.project_id) : undefined;
    // someone else's build gets the same 404 as a missing one
    if (!build || !project || project.user_id !== req.user.id) {
        res.status(404).json({ error: "Build not found" });
        return;
    }
    res.json({
        status: build.status,
        error: build.error,
        log: getBuildLog(build.id),
        pruned: build.log_pruned === 1,
    });
});
//# sourceMappingURL=builds.js.map