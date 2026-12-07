import express, { Router } from "express";
import { requireAuth } from "./auth.js";
import { env } from "../env.js";
import { decrypt } from "../crypto.js";
import { getUserTokenEnc, createProject, getProjectByRepoId, getProjectsByUser, getProject, deleteProject, markProjectDeploymentsStopped, setProjectPreviews, getPreviewsByProject, getPreviewsWithStatus, setProjectPort, } from "../store/store.js";
import { getRepoById, upsertWebhook, deleteWebhook, setWebhookEvents } from "../github.js"; // deleteWebhook is new
import { removeExistingContainer } from "../deploy/deploy.js";
import { requestPreviewTeardown } from "../preview.js";
import { slugify } from "../slug.js";
export const projectsRouter = Router();
projectsRouter.get("/api/projects", requireAuth, (req, res) => {
    res.json(getProjectsByUser(req.user.id));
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
    const enc = getUserTokenEnc(req.user.id);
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
        const hookId = await upsertWebhook(token, repo.full_name, `${env("WEBHOOK_BASE_URL")}/webhook`, env("WEBHOOK_SECRET"));
        const project = createProject({
            userId: req.user.id,
            githubRepoId: repo.id,
            fullName: repo.full_name,
            slug: slugify(repo.full_name),
            cloneUrl: repo.clone_url,
            branch: repo.default_branch,
            webhookId: hookId,
        });
        res.status(201).json(project);
    }
    catch (err) {
        console.error("[projects] add failed:", err.message);
        res.status(502).json({ error: err.message });
    }
});
projectsRouter.delete("/api/projects/:id", requireAuth, async (req, res) => {
    const project = getProject(Number(req.params.id));
    // someone else's project gets the same 404 as a missing one
    if (!project || project.user_id !== req.user.id) {
        res.status(404).json({ error: "Project not found" });
        return;
    }
    // 1. mark stopped first, so the health checker doesn't "restart" the container we're about to remove
    markProjectDeploymentsStopped(project.id);
    // 2. best-effort webhook removal; report the outcome instead of failing the whole request
    let webhookRemoved = false;
    const enc = getUserTokenEnc(req.user.id);
    if (enc && project.webhook_id) {
        try {
            await deleteWebhook(decrypt(enc), project.full_name, project.webhook_id);
            webhookRemoved = true;
        }
        catch (err) {
            console.warn("[projects] webhook delete failed:", err.message);
        }
    }
    // 3. stop and remove the container
    await removeExistingContainer(`krane-${project.slug}`, `remove-${project.id}`);
    // preview containers belong to the project too; remove them before their rows disappear
    for (const preview of getPreviewsByProject(project.id)) {
        await removeExistingContainer(`krane-${preview.name}`, `remove-${project.id}-pr-${preview.pr_number}`);
    }
    // 4. finally delete the project row (deployment history stays, now marked stopped)
    deleteProject(project.id);
    res.json({ ok: true, webhookRemoved });
});
projectsRouter.patch("/api/projects/:id/previews", requireAuth, express.json(), async (req, res) => {
    const project = getProject(Number(req.params.id));
    // someone else's project gets the same 404 as a missing one
    if (!project || project.user_id !== req.user.id) {
        res.status(404).json({ error: "Project not found" });
        return;
    }
    if (typeof req.body?.enabled !== "boolean") {
        res.status(400).json({ error: "enabled must be true or false" });
        return;
    }
    if (!project.webhook_id) {
        res.status(400).json({ error: "This project has no webhook to update" });
        return;
    }
    const enc = getUserTokenEnc(req.user.id);
    if (!enc) {
        res.status(401).json({ error: "Please log in again to grant repository access", reauth: true });
        return;
    }
    try {
        // update GitHub first, so the database never claims previews are on when the hook isn't sending the events
        await setWebhookEvents(decrypt(enc), project.full_name, project.webhook_id, req.body.enabled ? ["push", "pull_request"] : ["push"]);
        setProjectPreviews(project.id, req.body.enabled);
        let removedPreviews = 0;
        if (!req.body.enabled) {
            for (const preview of getPreviewsByProject(project.id).filter((p) => p.state === "open")) {
                await requestPreviewTeardown(preview);
                removedPreviews++;
            }
        }
        res.json({ previewsEnabled: req.body.enabled, removedPreviews });
    }
    catch (err) {
        console.error("[projects] previews toggle failed:", err.message);
        res.status(502).json({ error: err.message });
    }
});
projectsRouter.get("/api/projects/:id/previews", requireAuth, (req, res) => {
    const project = getProject(Number(req.params.id));
    // someone else's project gets the same 404 as a missing one
    if (!project || project.user_id !== req.user.id) {
        res.status(404).json({ error: "Project not found" });
        return;
    }
    res.json(getPreviewsWithStatus(project.id));
});
projectsRouter.put("/api/projects/:id/port", requireAuth, express.json(), (req, res) => {
    const project = getProject(Number(req.params.id));
    // someone else's project gets the same 404 as a missing one
    if (!project || project.user_id !== req.user.id) {
        res.status(404).json({ error: "Project not found" });
        return;
    }
    const port = req.body?.port;
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        res.status(400).json({ error: "Port must be a whole number between 1 and 65535" });
        return;
    }
    setProjectPort(project.id, port);
    res.json({ port });
});
//# sourceMappingURL=projects.js.map