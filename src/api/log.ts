import { WebSocket, WebSocketServer } from "ws";
import http from "http";
import Docker from "dockerode";
import { getLatestDeployment } from "../store/store.js";

const docker = new Docker();

export function createLogServer(server: http.Server) {
    const wss = new WebSocketServer({ server, path: "/logs" });
    wss.on("connection", async (ws: WebSocket, req) => {
        const url = new URL(req.url || "", `http://${req.headers.host}`);
        const repoName = url.searchParams.get("repoName");

        if (!repoName) {
            ws.send(JSON.stringify({ error: "repoName query parameter is required" }));
            ws.close();
            return;
        }

        const deployment = await getLatestDeployment(repoName);
        if (!deployment) {
            ws.send(JSON.stringify({ error: `No deployment found for repo ${repoName}` }));
            ws.close();
            return;
        }
        console.log(`[logs] Client connected for ${repoName} (container ${deployment.container_id.slice(0, 12)})`);

        const container = docker.getContainer(deployment.container_id);
        try {
            const logStream = await container.logs({
                follow: true,
                stdout: true,
                stderr: true,
                tail: 100
            });
            logStream.on("data", (chunk: Buffer) => {
                const text = chunk.length > 8 ? chunk.subarray(8).toString("utf-8") : chunk.toString("utf-8");
                if (ws.readyState === WebSocket.OPEN) {
                    ws.send(text);
                }
            });

            logStream.on("end", () => {
                console.log(`[logs] Stream ended for ${repoName}`);
                ws.close();
            });

            ws.on("close", () => {
                console.log(`[logs] Client disconnected for ${repoName}`);
                logStream.removeAllListeners(); // stop pulling logs once nobody's listening
            });
        } catch (error) {
            console.error(`[logs] Error occurred while fetching logs for ${repoName}:`, error);
            ws.send(JSON.stringify({ error: `Failed to fetch logs for repo ${repoName}` }));
            ws.close();
        }
    })
    console.log("Log WebSocket server attached at /logs");
}