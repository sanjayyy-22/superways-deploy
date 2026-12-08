import { Router } from "express";
// true if the check succeeds within the time limit; an error or a timeout counts as down
export function within(ms, check) {
    return new Promise((resolve) => {
        const timer = setTimeout(() => resolve(false), ms);
        Promise.resolve()
            .then(check) // a check that throws synchronously is treated like one that rejects
            .then(() => resolve(true), () => resolve(false))
            .finally(() => clearTimeout(timer));
    });
}
export async function checkHealth(checks, timeoutMs = 2000) {
    const [database, redis, docker] = await Promise.all([
        within(timeoutMs, checks.database),
        within(timeoutMs, checks.redis),
        within(timeoutMs, checks.docker),
    ]);
    return { ok: database && redis && docker, database, redis, docker };
}
export function createHealthRouter(checks) {
    const router = Router();
    // no login needed: it reveals only booleans, and monitors and Docker health checks cannot log in
    router.get("/healthz", async (_req, res) => {
        const result = await checkHealth(checks);
        res.status(result.ok ? 200 : 503).json(result);
    });
    return router;
}
//# sourceMappingURL=health-core.js.map