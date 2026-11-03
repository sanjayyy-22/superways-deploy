import type { Job } from "bullmq";
import { getPreviewByName, markNamedDeploymentsStopped } from "../store/store.js";
import { removeExistingContainer } from "../deploy/deploy.js";
import type { TeardownJobData } from "./queue.js";

export async function removePreviewContainer(job: Job<TeardownJobData>) {
  const { repoName } = job.data;

  // safety: this job may only ever remove a registered preview, never a production container
  if (!getPreviewByName(repoName)) {
    throw new Error(`${repoName} is not a known preview, refusing to remove it`);
  }

  console.log(`[${job.id}] Removing preview ${repoName}`);
  // mark stopped first, or the health checker would "restart" the container we are about to remove
  markNamedDeploymentsStopped(repoName);
  await removeExistingContainer(`krane-${repoName}`, job.id!);
  console.log(`[${job.id}] Preview ${repoName} removed`);
  return { removed: repoName };
}