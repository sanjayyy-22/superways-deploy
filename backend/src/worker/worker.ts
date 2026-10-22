import { Worker, Job } from "bullmq";
import { simpleGit } from "simple-git";
import path from "path";
import fs from "fs/promises";
import type { BuildJobData, RollbackJobData } from "./queue.js";
import { detectRuntime } from "../detector/detector.js";
import { buildDockerImage } from "../builder/builder.js";
import { runContainer } from "../deploy/deploy.js";
import { recordDeployment, markPreviousDeploymentsReplaced, getAllDeployments, getProject, getUserTokenEnc } from "../store/store.js";
import dotenv from "dotenv";
import { runExclusive } from "./mutex.js";
import { decrypt } from "../crypto.js";
import "dotenv/config";
import { rollbackDeployment } from "./rollback.js";
dotenv.config();

const connection = {
  host: process.env.REDIS_HOST || "localhost",
  port: Number(process.env.REDIS_PORT) || 6379,
};



const WORKSPACE_DIR = path.join(process.cwd(), "workspace");

async function cloneRepo(job: Job<BuildJobData>) {
  const { repoUrl, branch, commitSha, repoName, projectId } = job.data;

  const jobDir = path.join(WORKSPACE_DIR, `${repoName}-${commitSha.slice(0, 7)}`);
  await fs.rm(jobDir, { recursive: true, force: true });
  await fs.mkdir(jobDir, { recursive: true });

  // Use the project owner's own (encrypted) GitHub token instead of a shared PAT
  const project = getProject(projectId);
  if (!project) throw new Error(`Project ${projectId} no longer exists`);

  const tokenEnc = getUserTokenEnc(project.user_id);
  if (!tokenEnc) {
    throw new Error("Project owner has no stored GitHub token; they need to log in again");
  }
  const token = decrypt(tokenEnc);

  console.log(`[${job.id}] Cloning ${project.full_name} (${branch}) into ${jobDir}`);

  const authenticatedUrl = repoUrl.replace(
    "https://github.com/",
    `https://x-access-token:${token}@github.com/`
  );

  const git = simpleGit();
  try {
    await git.clone(authenticatedUrl, jobDir, [
      "--branch", branch,
      "--single-branch",
      "--depth", "1",
      "-c", "http.https://github.com/.extraheader=", // clear Codespaces' injected credential
    ]);
  } catch (err: any) {
    // git errors can echo the clone URL; never let a token reach the logs
    throw new Error(String(err.message).split(token).join("***"));
  }

  const repoGit = simpleGit(jobDir);
  await repoGit.checkout(commitSha).catch(() => {
    console.warn(`[${job.id}] Couldn't checkout exact SHA ${commitSha} (shallow clone), using branch HEAD`);
  });

  try {
    await repoGit.remote(["set-url", "origin", repoUrl]); // strip the token from the stored remote
  } catch {
    console.warn(`[${job.id}] Failed to strip credentials from remote; jobDir is deleted on the next run anyway`);
  }

  console.log(`[${job.id}] Clone complete: ${jobDir}`);
  return jobDir;
}

const worker = new Worker<BuildJobData>(
  "buildQueue",
  async (job) => {
    return runExclusive(job.data.repoName, async () => {
      if (job.name === "rollback") {
        return rollbackDeployment(job as unknown as Job<RollbackJobData>);
      }
      console.log(`[${job.id}] Starting job for ${job.data.repoName}`);
      const clonedPath = await cloneRepo(job);

      const detection = await detectRuntime(clonedPath);
      console.log(`[${job.id}] Detected runtime: ${detection.runtime}`);

      const imageTag = `krane/${job.data.repoName}:${job.data.commitSha.slice(0, 7)}`;
      await buildDockerImage(clonedPath, detection, imageTag, job.id!);

      const { containerId, hostPort } = await runContainer(imageTag, job.data.repoName, job.id!);
      markPreviousDeploymentsReplaced(job.data.repoName);
      recordDeployment({
        repoName: job.data.repoName,
        commitSha: job.data.commitSha,
        imageTag,
        containerId,
        containerName: `krane-${job.data.repoName}`,
        hostPort,
        projectId: job.data.projectId,
      });

      console.log(`[${job.id}] Deployment recorded in database`);
      return { clonedPath, runtime: detection.runtime, imageTag, containerId, hostPort };
    });
  },
  { connection, concurrency: 5 }
);

worker.on("completed", (job) => {
  console.log(`[${job.id}] Job completed`);
  console.log(getAllDeployments());
});

worker.on("failed", (job, err) => {
  console.error(`[${job?.id}] Job failed:`, err.message);
});

console.log("Worker started, listening for build jobs...");