import Docker from "dockerode";
import { getAllDeployments, markDeploymentFailed, updateDeploymentContainer, } from "../store/store.js";
import { runContainer } from "../deploy/deploy.js";
const docker = new Docker();
export async function reconcileDeployments() {
    const running = getAllDeployments().filter((d) => d.status === "running");
    const counts = { ok: 0, started: 0, recreated: 0, failed: 0 };
    for (const d of running) {
        try {
            const container = docker.getContainer(d.container_id);
            const info = await container.inspect().catch((err) => {
                if (err.statusCode === 404)
                    return null; // container no longer exists
                throw err;
            });
            if (info?.State.Running) {
                // healthy, but repair the saved port if it drifted
                const livePort = hostPortOf(info);
                if (Number.isInteger(livePort) && livePort !== d.host_port) {
                    updateDeploymentContainer(d.id, d.container_id, livePort);
                    console.log(`[reconcile] ${d.repo_name}: corrected saved port ${d.host_port} -> ${livePort}`);
                }
                counts.ok++;
                continue;
            }
            if (info) {
                // exists but stopped (typical after the machine restarted): start it in place
                await container.start();
                const livePort = hostPortOf(await container.inspect());
                if (!Number.isInteger(livePort))
                    throw new Error("container started but has no host port");
                updateDeploymentContainer(d.id, d.container_id, livePort);
                counts.started++;
                console.log(`[reconcile] ${d.repo_name}: started stopped container on port ${livePort}`);
                continue;
            }
            // container is gone entirely: recreate it from the image if we still have it
            try {
                await docker.getImage(d.image_tag).inspect();
            }
            catch {
                markDeploymentFailed(d.id);
                counts.failed++;
                console.warn(`[reconcile] ${d.repo_name}: container and image are gone, marked failed`);
                continue;
            }
            const { containerId, hostPort } = await runContainer(d.image_tag, d.repo_name, `reconcile-${d.id}`);
            updateDeploymentContainer(d.id, containerId, hostPort);
            counts.recreated++;
            console.log(`[reconcile] ${d.repo_name}: recreated from image on port ${hostPort}`);
        }
        catch (err) {
            // leave it for the health checker rather than failing the whole startup
            console.error(`[reconcile] ${d.repo_name}: ${err.message}`);
        }
    }
    console.log(`[reconcile] ${running.length} running deployment(s): ${counts.ok} ok, ${counts.started} started, ` +
        `${counts.recreated} recreated, ${counts.failed} failed`);
}
function hostPortOf(info) {
    for (const bindings of Object.values(info.NetworkSettings.Ports)) {
        const hostPort = bindings?.[0]?.HostPort;
        if (hostPort)
            return Number(hostPort);
    }
    return NaN;
}
//# sourceMappingURL=reconcile.js.map