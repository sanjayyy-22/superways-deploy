import type { Job } from "bullmq";
import Docker from "dockerode";
import {
  getDeployment, markPreviousDeploymentsReplaced, recordDeployment, setBuildStatus,
} from "../store/store.js";
import { runContainer } from "../deploy/deploy.js";
import type { RollbackJobData } from "./queue.js";

const docker = new Docker();

export async function rollbackDeployment(
  job: Job<RollbackJobData>,
  buildId: number,
  log: (text: string) => void
) {
  const { projectId, deploymentId, repoName } = job.data;

  const target = getDeployment(deploymentId);
  if (!target || target.project_id !== projectId || target.repo_name !== repoName) {
    throw new Error(`Deployment ${deploymentId} not found for project ${projectId}`);
  }

  try {
    await docker.getImage(target.image_tag).inspect();
  } catch {
    throw new Error(`Image ${target.image_tag} no longer exists, so this deployment can't be rolled back`);
  }

  log(`Rolling back to ${target.commit_sha.slice(0, 7)} using existing image ${target.image_tag}`);
  setBuildStatus(buildId, "starting");
  const { containerId, hostPort } = await runContainer(target.image_tag, repoName, job.id!);

  markPreviousDeploymentsReplaced(repoName);
  const newDeploymentId = recordDeployment({
    repoName,
    commitSha: target.commit_sha,
    imageTag: target.image_tag,
    containerId,
    containerName: `krane-${repoName}`,
    hostPort,
    projectId,
  });

  log(`Rollback complete: now on port ${hostPort}`);
  return { deploymentId: newDeploymentId, containerId, hostPort };
}