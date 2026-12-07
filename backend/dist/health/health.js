import Docker from "dockerode";
import { getAllDeployments, markDeploymentFailed, getRestartCount, recordRestartAttempt, updateDeploymentContainer, } from "../store/store.js";
import { runContainer } from "../deploy/deploy.js";
const docker = new Docker();
const CHECK_INTERVAL_MS = 30_000;
const MAX_RESTART_ATTEMPTS = 3;
async function isContainerHealthy(containerId) {
    try {
        const info = await docker.getContainer(containerId).inspect();
        return info.State.Running;
    }
    catch {
        return false; // 404: the container no longer exists
    }
}
async function checkDeployment(deployment) {
    if (await isContainerHealthy(deployment.container_id))
        return;
    console.warn(`[health] ${deployment.repo_name} (container ${deployment.container_id.slice(0, 12)}) is down`);
    const attempts = getRestartCount(deployment.id);
    if (attempts >= MAX_RESTART_ATTEMPTS) {
        console.error(`[health] ${deployment.repo_name} exceeded max restart attempts, marking failed`);
        markDeploymentFailed(deployment.id);
        return;
    }
    console.log(`[health] Attempting restart ${attempts + 1}/${MAX_RESTART_ATTEMPTS} for ${deployment.repo_name}`);
    recordRestartAttempt(deployment.id);
    try {
        const { containerId, hostPort } = await runContainer(deployment.image_tag, deployment.repo_name, `health-restart-${deployment.id}`);
        // without this, the next check inspects the old container id and "restarts" a healthy app again
        updateDeploymentContainer(deployment.id, containerId, hostPort);
        console.log(`[health] Restarted ${deployment.repo_name} on port ${hostPort}`);
    }
    catch (err) {
        console.error(`[health] Restart failed for ${deployment.repo_name}:`, err.message);
    }
}
export function startHealthChecker() {
    console.log(`[health] Health checker started (every ${CHECK_INTERVAL_MS / 1000}s)`);
    setInterval(async () => {
        const running = getAllDeployments().filter((d) => d.status === "running");
        for (const deployment of running) {
            await checkDeployment(deployment);
        }
    }, CHECK_INTERVAL_MS);
}
//# sourceMappingURL=health.js.map