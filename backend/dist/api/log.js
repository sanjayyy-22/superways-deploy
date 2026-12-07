import Docker from "dockerode";
import { getLatestDeployment, getProject } from "../store/store.js";
const docker = new Docker();
export async function streamLogsHandler(req, res) {
    const repoName = req.query.repoName;
    if (!repoName) {
        res.status(400).json({ error: "repoName query parameter is required" });
        return;
    }
    const deployment = getLatestDeployment(repoName);
    if (!deployment) {
        res.status(404).json({ error: `No deployment found for repo ${repoName}` });
        return;
    }
    const project = deployment.project_id ? getProject(deployment.project_id) : undefined;
    if (!project || project.user_id !== req.user?.id) {
        // same message as "not found" so we don't reveal that someone else's deployment exists
        res.status(404).json({ error: `No deployment found for repo ${repoName}` });
        return;
    }
    // SSE requires these specific headers
    res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        "Connection": "keep-alive",
    });
    console.log(`[logs] Client connected for ${repoName} (container ${deployment.container_id.slice(0, 12)})`);
    const container = docker.getContainer(deployment.container_id);
    try {
        const logStream = await container.logs({ follow: true, stdout: true, stderr: true, tail: 100 });
        logStream.on("data", (chunk) => {
            const text = chunk.length > 8 ? chunk.subarray(8).toString("utf-8") : chunk.toString("utf-8");
            // SSE format: each message must be prefixed "data: " and end with two newlines
            res.write(`data: ${JSON.stringify(text)}\n\n`);
        });
        logStream.on("end", () => {
            console.log(`[logs] Stream ended for ${repoName}`);
            res.end();
        });
        req.on("close", () => {
            console.log(`[logs] Client disconnected for ${repoName}`);
            logStream.removeAllListeners();
        });
    }
    catch (err) {
        console.error(`[logs] Error fetching logs for ${repoName}:`, err.message);
        res.write(`data: ${JSON.stringify("Error: could not attach to container logs")}\n\n`);
        res.end();
    }
}
//# sourceMappingURL=log.js.map