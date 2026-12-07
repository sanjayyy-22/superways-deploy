import { buildQueue } from "../worker/queue.js";
const dayMs = 24 * 60 * 60 * 1000;
async function main() {
    const completed = await buildQueue.clean(dayMs, 10000, "completed");
    const failed = await buildQueue.clean(dayMs, 10000, "failed");
    console.log(`removed ${completed.length} completed and ${failed.length} failed jobs older than 1 day`);
    await buildQueue.close();
}
main();
//# sourceMappingURL=clean-queue.js.map