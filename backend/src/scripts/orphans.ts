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

main();