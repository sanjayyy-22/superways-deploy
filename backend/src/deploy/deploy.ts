import Docker from "dockerode";
import { decrypt } from "../crypto.js";
import { getProjectBySlug, getEnvVarsEnc, getProjectByDeploymentName } from "../store/store.js";

const docker = new Docker();

export interface RunResult{
    containerId: string;
    hostPort: number;
}

export async function removeExistingContainer(containerName: string, jobId: string | number){
    const existing = docker.getContainer(containerName);
    try{
        const info = await existing.inspect();
        console.log(`[${jobId}] Found existing container for this repo (${info.State.Status}) — removing`);
        if(info.State.Status === "running"){
            await existing.stop();
        }
        await existing.remove();

    }catch(e:any){
        if(e.statusCode !== 404){
            console.warn(`[${jobId}] Unexpected error checking for existing container:`, e.message);
        }
    }
}

function envNumber(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function resourceLimits() {
  const memoryBytes = Math.round(envNumber("CONTAINER_MEMORY_MB", 512) * 1024 * 1024);
  return {
    Memory: memoryBytes,
    MemorySwap: memoryBytes, // equal to Memory means no swap, so the limit is a real ceiling
    NanoCpus: Math.round(envNumber("CONTAINER_CPUS", 1) * 1e9),
    PidsLimit: Math.round(envNumber("CONTAINER_PIDS", 256)),
  };
}


function appPortFor(repoName: string): number {
  return getProjectByDeploymentName(repoName)?.app_port ?? 8080;
}

// Variables are decrypted only here, at container creation, and never logged.
function loadEnv(repoName: string, port: number): string[] {
  // production variables belong to the project itself; previews (named <slug>-pr-N) get none
  const project = getProjectBySlug(repoName);
  const vars = project ? getEnvVarsEnc(project.id) : [];

  const env = vars
    .filter((v) => v.key !== "PORT") // reserved: the platform sets it
    .map((v) => {
      try {
        return `${v.key}=${decrypt(v.value_enc)}`;
      } catch {
        throw new Error(`Could not decrypt environment variable ${v.key}. Set it again in the project settings.`);
      }
    });

  env.push(`PORT=${port}`);
  return env;
}

export async function runContainer(
  imageTag: string,
  repoName: string,
  jobId: string | number
): Promise<RunResult> {
  const containerName = `krane-${repoName}`;
  await removeExistingContainer(containerName, jobId);

  const port = appPortFor(repoName);
  const portKey = `${port}/tcp`;

  const container = await docker.createContainer({
    name: containerName,
    Image: imageTag,
    Labels: { "krane.managed": "true", "krane.slug": repoName },
    Env: loadEnv(repoName, port),
    ExposedPorts: { [portKey]: {} },
    HostConfig: {
      PortBindings: { [portKey]: [{ HostIp: "127.0.0.1", HostPort: "0" }] },
      ...resourceLimits(),
    },
  });

  await container.start();

  const info = await container.inspect();
  const hostPort = Number(info.NetworkSettings.Ports[portKey]?.[0]?.HostPort);

  console.log(`[${jobId}] Container started: ${containerName} (${container.id.slice(0, 12)}), app port ${port} -> localhost:${hostPort}`);

  return { containerId: container.id, hostPort };
}