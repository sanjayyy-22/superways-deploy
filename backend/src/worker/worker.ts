import { Worker, Job } from "bullmq";
import {simpleGit} from "simple-git";
import path from "path";
import fs from "fs/promises";
import type { BuildJobData } from "./queue.js";
import { detectRuntime } from "../detector/detector.js";
import { buildDockerImage } from "../builder/builder.js";
import { runContainer } from "../deploy/deploy.js";
import { recordDeployment, markPreviousDeploymentsReplaced, getAllDeployments } from "../store/store.js";
import dotenv from "dotenv";
import { runExclusive } from "./mutex.js";
dotenv.config();

const connection = {
  host: process.env.REDIS_HOST || "localhost",
  port: Number(process.env.REDIS_PORT) || 6379,
};



const WORKSPACE_DIR = path.join(process.cwd(), "workspace");

async function cloneRepo(job: Job<BuildJobData>) {
  const { repoUrl, branch, commitSha, repoName } = job.data;

  const jobDir = path.join(WORKSPACE_DIR, `${repoName}-${commitSha.slice(0, 7)}`);
  await fs.rm(jobDir, { recursive: true, force: true });
  await fs.mkdir(jobDir, { recursive: true });

  console.log(`[${job.id}] Cloning ${repoUrl} (${branch}) into ${jobDir}`);

  const token = process.env.GITHUB_CLONE_TOKEN;
  if (!token) throw new Error("GITHUB_CLONE_TOKEN environment variable is required");
  
  const authenticatedUrl = repoUrl.replace(
    "https://github.com/",
    `https://x-access-token:${token}@github.com/`
  );

  const git = simpleGit();
  await git.clone(authenticatedUrl, jobDir, [
    "--branch", branch,
    "--single-branch",
    "--depth", "1",
    "-c", "http.https://github.com/.extraheader=", // still clear Codespaces' injected header
  ]);

  const repoGit = simpleGit(jobDir);
  await repoGit.checkout(commitSha).catch(() => {
    console.warn(`[${job.id}] Couldn't checkout exact SHA ${commitSha} (shallow clone) — using branch HEAD`);
  });

  console.log(`[${job.id}] Clone complete: ${jobDir}`);
  try {
    await repoGit.remote(["set-url", "origin", repoUrl]);
  } catch (err) {
    console.warn(`[${job.id}] Failed to strip credentials from remote — jobDir will be deleted next run anyway`);
  }
  return jobDir;
}

const worker = new Worker<BuildJobData>(
  "buildQueue",
  async (job) => {
    return runExclusive(job.data.repoName, async () => {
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