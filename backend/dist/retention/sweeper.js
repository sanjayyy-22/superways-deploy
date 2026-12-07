import fs from "fs/promises";
import path from "path";
import { buildQueue } from "../worker/queue.js";
import { pruneBuildLogs } from "../store/store.js";
import { planImagePrune, applyImagePrune } from "./images.js";
import { workspaceRoot } from "../config.js";
function envNumber(name, fallback, min = 0) {
    const n = Number(process.env[name]);
    return Number.isFinite(n) && n >= min ? n : fallback;
}
async function sweepWorkspace(maxAgeHours) {
    const dir = workspaceRoot();
    let entries;
    try {
        entries = await fs.readdir(dir);
    }
    catch {
        return 0; // no workspace folder yet
    }
    const cutoff = Date.now() - maxAgeHours * 3600_000;
    let removed = 0;
    for (const name of entries) {
        const p = path.join(dir, name);
        try {
            if ((await fs.stat(p)).mtimeMs < cutoff) {
                await fs.rm(p, { recursive: true, force: true });
                removed++;
            }
        }
        catch {
            // vanished while we looked: fine
        }
    }
    return removed;
}
// One failing step must not stop the others, so each is reported on its own.
async function step(name, parts, fn) {
    try {
        parts.push(`${name}: ${await fn()}`);
    }
    catch (err) {
        parts.push(`${name}: FAILED (${err.message})`);
    }
}
export async function runRetentionPass() {
    const parts = [];
    await step("logs", parts, async () => {
        const r = pruneBuildLogs(Math.floor(envNumber("BUILD_LOG_KEEP", 50)));
        return `pruned ${r.lines} line(s) from ${r.builds} build(s)`;
    });
    await step("queue", parts, async () => {
        const day = 24 * 3600 * 1000;
        const done = await buildQueue.clean(day, 1000, "completed");
        const failed = await buildQueue.clean(day, 1000, "failed");
        return `removed ${done.length + failed.length} job(s)`;
    });
    await step("workspace", parts, async () => {
        return `removed ${await sweepWorkspace(envNumber("RETENTION_WORKSPACE_HOURS", 6))} folder(s)`;
    });
    await step("images", parts, async () => {
        const plan = await planImagePrune({
            keepRollbacks: Math.floor(envNumber("IMAGE_KEEP_ROLLBACKS", 5)),
            graceMinutes: envNumber("IMAGE_GRACE_MINUTES", 60),
        });
        if (plan.skipped)
            return `skipped (${plan.skipped})`;
        const removable = plan.plans.filter((p) => p.action === "remove");
        if (process.env.IMAGE_PRUNE_ACTION !== "remove") {
            return `${removable.length} removable (report only; set IMAGE_PRUNE_ACTION=remove to delete)`;
        }
        const r = await applyImagePrune(plan.plans);
        return `removed ${r.removed} tag(s)${r.failed.length ? `, ${r.failed.length} failed` : ""}`;
    });
    console.log(`[retention] ${parts.join(" | ")}`);
}
export function startRetentionSweeper() {
    const everyMs = Math.max(10, envNumber("RETENTION_SWEEP_SECONDS", 6 * 3600)) * 1000;
    const imageMode = process.env.IMAGE_PRUNE_ACTION === "remove" ? "remove" : "report";
    let running = false; // a slow pass must not overlap the next one
    async function tick() {
        if (running)
            return;
        running = true;
        try {
            await runRetentionPass();
        }
        catch (err) {
            console.error("[retention] pass failed:", err.message);
        }
        finally {
            running = false;
        }
    }
    setTimeout(tick, Math.min(300_000, everyMs)); // first pass shortly after startup
    setInterval(tick, everyMs);
    console.log(`[retention] sweeper started (every ${everyMs / 1000}s, images: ${imageMode})`);
}
//# sourceMappingURL=sweeper.js.map