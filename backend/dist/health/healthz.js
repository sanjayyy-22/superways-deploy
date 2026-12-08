import Docker from "dockerode";
import { buildQueue } from "../worker/queue.js";
import { pingDatabase } from "../store/store.js";
import { createHealthRouter } from "./health-core.js";
const docker = new Docker();
export const healthRouter = createHealthRouter({
    database: async () => pingDatabase(),
    redis: async () => (await buildQueue.getJobCounts()),
    docker: () => docker.ping(),
});
//# sourceMappingURL=healthz.js.map