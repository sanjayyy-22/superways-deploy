import { Worker } from "bullmq";
import { simpleGit } from "simple-git";
import path from "path";
import fs from "fs/promises";
import { detectRuntime } from "../detector/detector.js";
import { buildDockerImage } from "../builder/builder.js";
import { runContainer } from "../deploy/deploy.js";
import { recordDeployment, markPreviousDeploymentsReplaced, getAllDeployments, getProject, getUserTokenEnc, createBuild, failInterruptedBuilds, finishBuild, getDeployment, setBuildStatus, getPreviewByName } from "../store/store.js";
import dotenv from "dotenv";
import { runExclusive } from "./mutex.js";
import { decrypt } from "../crypto.js";
import "dotenv/config";
import "../guard-proxy.js";
import { rollbackDeployment } from "./rollback.js";
import { createBuildLogger } from "./build-log.js";
import { removePreviewContainer } from "./teardown.js";
import { workspaceRoot } from "../config.js";
dotenv.config();
const connection = {
    host: process.env.REDIS_HOST || "localhost",
    port: Number(process.env.REDIS_PORT) || 6379,
};
const WORKSPACE_DIR = workspaceRoot();
function workspaceDir(repoName, commitSha, jobId) {
    return path.join(WORKSPACE_DIR, `${repoName}-${commitSha.slice(0, 7)}-${jobId}`);
}
async function cloneRepo(job) {
    const { repoUrl, branch, commitSha, repoName, projectId } = job.data;
    const jobDir = workspaceDir(repoName, commitSha, job.id);
    await fs.rm(jobDir, { recursive: true, force: true });
    await fs.mkdir(jobDir, { recursive: true });
    // Use the project owner's own (encrypted) GitHub token instead of a shared PAT
    const project = getProject(projectId);
    if (!project)
        throw new Error(`Project ${projectId} no longer exists`);
    const tokenEnc = getUserTokenEnc(project.user_id);
    if (!tokenEnc) {
        throw new Error("Project owner has no stored GitHub token; they need to log in again");
    }
    const token = decrypt(tokenEnc);
    console.log(`[${job.id}] Cloning ${project.full_name} (${branch}) into ${jobDir}`);
    const authenticatedUrl = repoUrl.replace("https://github.com/", `https://x-access-token:${token}@github.com/`);
    const git = simpleGit();
    try {
        await git.clone(authenticatedUrl, jobDir, [
            "--branch", branch,
            "--single-branch",
            "--depth", "1",
            "-c", "http.https://github.com/.extraheader=", // clear Codespaces' injected credential
        ]);
    }
    catch (err) {
        await fs.rm(jobDir, { recursive: true, force: true }).catch(() => { });
        // git errors can echo the clone URL; never let a token reach the logs
        throw new Error(String(err.message).split(token).join("***"));
    }
    const repoGit = simpleGit(jobDir);
    await repoGit.checkout(commitSha).catch(() => {
        console.warn(`[${job.id}] Couldn't checkout exact SHA ${commitSha} (shallow clone), using branch HEAD`);
    });
    try {
        await repoGit.remote(["set-url", "origin", repoUrl]); // strip the token from the stored remote
    }
    catch {
        console.warn(`[${job.id}] Failed to strip credentials from remote; jobDir is deleted on the next run anyway`);
    }
    console.log(`[${job.id}] Clone complete: ${jobDir}`);
    return jobDir;
}
const worker = new Worker("buildQueue", async (job) => {
    if (job.name === "teardown") {
        return runExclusive(job.data.repoName, () => removePreviewContainer(job));
    }
    if (job.name !== "build" && job.name !== "rollback") {
        throw new Error(`Unknown job type: ${job.name}`);
    }
    const isRollback = job.name === "rollback";
    const raw = job.data;
    const commitSha = isRollback
        ? getDeployment(raw.deploymentId)?.commit_sha ?? "unknown"
        : raw.commitSha;
    const buildId = createBuild({
        projectId: raw.projectId,
        jobId: String(job.id),
        commitSha,
        source: isRollback ? "rollback" : raw.source ?? "push",
    });
    const log = createBuildLogger(buildId, job.id);
    try {
        const result = await runExclusive(job.data.repoName, async () => {
            if (isRollback) {
                return rollbackDeployment(job, buildId, log);
            }
            setBuildStatus(buildId, "cloning");
            log(`Cloning ${job.data.repoUrl} (${job.data.branch})`);
            const clonedPath = await cloneRepo(job);
            log("Clone complete");
            const detection = await detectRuntime(clonedPath);
            log(`Detected runtime: ${detection.runtime}`);
            setBuildStatus(buildId, "building");
            const imageTag = `krane/${job.data.repoName}:${job.data.commitSha.slice(0, 7)}`;
            await buildDockerImage(clonedPath, detection, imageTag, log);
            // the project, or for a preview its PR, may have gone away while this build was running
            if (!getProject(job.data.projectId)) {
                throw new Error("Project was removed while this build was running");
            }
            if (job.data.source === "preview") {
                const preview = getPreviewByName(job.data.repoName);
                if (!preview || preview.state !== "open") {
                    throw new Error("Pull request was closed while this build was running");
                }
            }
            setBuildStatus(buildId, "starting");
            log("Starting container");
            const { containerId, hostPort } = await runContainer(imageTag, job.data.repoName, job.id);
            log(`Container started on port ${hostPort}`);
            markPreviousDeploymentsReplaced(job.data.repoName);
            const deploymentId = recordDeployment({
                repoName: job.data.repoName,
                commitSha: job.data.commitSha,
                imageTag,
                containerId,
                containerName: `krane-${job.data.repoName}`,
                hostPort,
                projectId: job.data.projectId,
            });
            return { deploymentId, clonedPath, runtime: detection.runtime, imageTag, containerId, hostPort };
        });
        finishBuild(buildId, { status: "live", deploymentId: result.deploymentId });
        return result;
    }
    catch (err) {
        const message = String(err.message).slice(0, 1000);
        log(`Build failed: ${message}`);
        finishBuild(buildId, { status: "failed", error: message });
        throw err; // BullMQ still records the failure too
    }
    finally {
        // the image is built (or the build failed), so the clone has no further use
        if (!isRollback) {
            await fs.rm(workspaceDir(job.data.repoName, raw.commitSha, job.id), { recursive: true, force: true })
                .catch(() => { });
        }
    }
}, { connection, concurrency: 5 });
const interrupted = failInterruptedBuilds();
await fs.rm(WORKSPACE_DIR, { recursive: true, force: true }).catch(() => { });
if (interrupted)
    console.warn(`Marked ${interrupted} interrupted build(s) as failed`);
worker.on("completed", (job) => {
    console.log(`[${job.id}] Job completed`);
    console.log(getAllDeployments());
});
worker.on("failed", (job, err) => {
    console.error(`[${job?.id}] Job failed:`, err.message);
});
console.log("Worker started, listening for build jobs...");
//# sourceMappingURL=worker.js.map