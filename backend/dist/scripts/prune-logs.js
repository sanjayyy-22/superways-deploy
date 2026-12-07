import "dotenv/config";
import { countPrunableBuildLogs, pruneBuildLogs } from "../store/store.js";
const keepArg = process.argv.find((a) => a.startsWith("--keep="));
const keepNum = keepArg ? Number(keepArg.split("=")[1]) : Number(process.env.BUILD_LOG_KEEP ?? 50);
const keep = Number.isInteger(keepNum) && keepNum >= 0 ? keepNum : 50;
const apply = process.argv.includes("--apply");
const plan = countPrunableBuildLogs(keep);
console.log(`keeping logs for the newest ${keep} builds per project`);
console.log(`${plan.builds} build(s) with ${plan.lines} log line(s) would be pruned`);
if (!apply) {
    console.log("dry run; re-run with --apply to delete them");
}
else {
    const done = pruneBuildLogs(keep);
    console.log(`pruned ${done.lines} log line(s) from ${done.builds} build(s)`);
}
//# sourceMappingURL=prune-logs.js.map