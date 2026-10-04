import Docker from "dockerode";
import { getAllDeployments, markDeploymentFailed, getRestartCount, recordRestartAttempt } from "../store/store.js";
import { runContainer } from "../deploy/deploy.js";

const docker = new Docker();
const CHECK_INTERVAL_MS = 30_000;
const MAX_RESTART_ATTEMPTS = 3;

async function isContainerHealthy(containerId: string): Promise<boolean> {
  try {
    const container = docker.getContainer(containerId);
    const info = await container.inspect();
    return info.State.Running;
  } catch (err: any) {
    // 404 means the container doesn't exist at all anymore
    return false;
  }
}

async function checkDeployment(deployment: ReturnType<typeof getAllDeployments>[number]) {
  const healthy = await isContainerHealthy(deployment.container_id);

  if (healthy) return;

  console.warn(`[health] ${deployment.repo_name} (container ${deployment.container_id.slice(0, 12)}) is down`);

  const attempts = getRestartCount(deployment.id);

  if (attempts >= MAX_RESTART_ATTEMPTS) {
    console.error(`[health] ${deployment.repo_name} exceeded max restart attempts — marking failed`);
    markDeploymentFailed(deployment.id);
    return;
  }

  console.log(`[health] Attempting restart ${attempts + 1}/${MAX_RESTART_ATTEMPTS} for ${deployment.repo_name}`);
  recordRestartAttempt(deployment.id);

  try {
    await runContainer(deployment.image_tag, deployment.repo_name, `health-restart-${deployment.id}`);
    console.log(`[health] Restarted ${deployment.repo_name} successfully`);
  } catch (err: any) {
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