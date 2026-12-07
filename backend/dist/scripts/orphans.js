import "dotenv/config";
import { findOrphans, removeOrphan } from "../health/orphan.js";
const graceArg = process.argv.find((a) => a.startsWith("--grace="));
const grace = graceArg ? Number(graceArg.split("=")[1]) : Number(process.env.ORPHAN_GRACE_MINUTES ?? 15);
const remove = process.argv.includes("--remove");
async function main() {
    const orphans = await findOrphans(Number.isFinite(grace) && grace >= 0 ? grace : 15);
    if (orphans.length === 0) {
        console.log("no orphaned containers");
        return;
    }
    console.table(orphans.map((o) => ({ name: o.name, state: o.state, age_min: o.ageMinutes, id: o.id.slice(0, 12) })));
    if (!remove) {
        console.log("report only; re-run with --remove to delete them");
        return;
    }
    for (const o of orphans) {
        await removeOrphan(o.id);
        console.log(`removed ${o.name}`);
    }
}
function envNumber(name, fallback) {
    const n = Number(process.env[name]);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
}
export function startOrphanSweeper() {
    const action = process.env.ORPHAN_ACTION === "remove" ? "remove" : "report";
    const grace = envNumber("ORPHAN_GRACE_MINUTES", 15);
    const everyMs = Math.max(5, envNumber("ORPHAN_SWEEP_SECONDS", 600)) * 1000;
    const reported = new Set(); // report each orphan once, not on every pass
    async function sweep() {
        try {
            for (const o of await findOrphans(grace)) {
                if (action === "remove") {
                    await removeOrphan(o.id);
                    console.warn(`[orphans] removed ${o.name} (${o.state}, ${o.ageMinutes} min old): no running deployment pointed at it`);
                }
                else if (!reported.has(o.id)) {
                    reported.add(o.id);
                    console.warn(`[orphans] ${o.name} (${o.state}, ${o.ageMinutes} min old) has no running deployment; set ORPHAN_ACTION=remove to clean up`);
                }
            }
        }
        catch (err) {
            console.error("[orphans] sweep failed:", err.message);
        }
    }
    // first pass shortly after startup, once reconciliation has had time to settle
    setTimeout(sweep, Math.min(60_000, everyMs));
    setInterval(sweep, everyMs);
    console.log(`[orphans] sweeper started (${action}, grace ${grace} min, every ${everyMs / 1000}s)`);
}
main();
//# sourceMappingURL=orphans.js.map