import express, { Router } from "express";
import { requireAuth } from "./auth.js";
import { encrypt } from "../crypto.js";
import { getProject, listEnvKeys, setEnvVar, deleteEnvVar } from "../store/store.js";
export const projectEnvRouter = Router();
const KEY_RE = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const MAX_VALUE_BYTES = 8 * 1024;
const MAX_VARS = 100;
// someone else's project gets the same 404 as a missing one
function ownedProject(req, res) {
    const project = getProject(Number(req.params.id));
    if (!project || project.user_id !== req.user.id) {
        res.status(404).json({ error: "Project not found" });
        return null;
    }
    return project;
}
// keys only: values are never sent back to the browser
projectEnvRouter.get("/api/projects/:id/env", requireAuth, (req, res) => {
    const project = ownedProject(req, res);
    if (!project)
        return;
    res.json(listEnvKeys(project.id));
});
projectEnvRouter.put("/api/projects/:id/env", requireAuth, express.json(), (req, res) => {
    const project = ownedProject(req, res);
    if (!project)
        return;
    const key = String(req.body?.key ?? "");
    const value = req.body?.value;
    if (!KEY_RE.test(key)) {
        res.status(400).json({ error: "Key must start with a letter or underscore and contain only letters, digits and underscores" });
        return;
    }
    if (key === "PORT") {
        res.status(400).json({ error: "PORT is set by superways-deploy and can't be overridden" });
        return;
    }
    if (typeof value !== "string" || value.includes("\0") || Buffer.byteLength(value) > MAX_VALUE_BYTES) {
        res.status(400).json({ error: "Value must be text under 8 KB" });
        return;
    }
    const existing = listEnvKeys(project.id);
    if (!existing.some((e) => e.key === key) && existing.length >= MAX_VARS) {
        res.status(400).json({ error: `A project can have at most ${MAX_VARS} variables` });
        return;
    }
    setEnvVar(project.id, key, encrypt(value));
    res.json({ ok: true });
});
projectEnvRouter.delete("/api/projects/:id/env/:key", requireAuth, (req, res) => {
    const project = ownedProject(req, res);
    if (!project)
        return;
    if (!deleteEnvVar(project.id, req.params.key)) {
        res.status(404).json({ error: "Variable not found" });
        return;
    }
    res.json({ ok: true });
});
//# sourceMappingURL=project-env.js.map