import { Queue } from "bullmq";
const connection = {
    host: process.env.REDIS_HOST || "localhost",
    port: process.env.REDIS_PORT ? parseInt(process.env.REDIS_PORT) : 6379,
};
export const buildQueue = new Queue("buildQueue", {
    connection,
    defaultJobOptions: {
        removeOnComplete: { count: 100 },
        removeOnFail: { count: 200 },
    },
});
//# sourceMappingURL=queue.js.map