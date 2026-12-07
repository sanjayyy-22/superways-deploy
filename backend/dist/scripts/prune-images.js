import "dotenv/config";
import { planImagePrune, applyImagePrune } from "../retention/images.js";
function numArg(name, fallback) {
    const a = process.argv.find((x) => x.startsWith(`--${name}=`));
    const n = a ? Number(a.split("=")[1]) : NaN;
    return Number.isFinite(n) && n >= 0 ? n : fallback;
}
async function main() {
    const keepRollbacks = numArg("keep", Number(process.env.IMAGE_KEEP_ROLLBACKS ?? 5));
    const graceMinutes = numArg("grace", Number(process.env.IMAGE_GRACE_MINUTES ?? 60));
    const apply = process.argv.includes("--apply");
    const { skipped, plans } = await planImagePrune({ keepRollbacks, graceMinutes });
    if (skipped) {
        console.log(`skipped: ${skipped}`);
        return;
    }
    if (plans.length === 0) {
        console.log("no krane images found");
        return;
    }
    console.table(plans.map((p) => ({
        tags: p.tags.join(", "),
        size_mb: p.sizeMb,
        age_min: p.ageMinutes,
        action: p.action,
        reason: p.reason,
    })));
    const toRemove = plans.filter((p) => p.action === "remove");
    console.log(`${toRemove.length} of ${plans.length} image(s) would be removed (size counts shared layers, so real savings are smaller)`);
    if (!apply) {
        console.log("dry run; re-run with --apply to remove them");
        return;
    }
    const { removed, failed } = await applyImagePrune(plans);
    console.log(`removed ${removed} tag(s)`);
    for (const f of failed)
        console.warn(`could not remove ${f}`);
}
main();
//# sourceMappingURL=prune-images.js.map