import Docker from "dockerode";
import { decrypt } from "../crypto.js";
import { getProjectBySlug, getEnvVarsEnc } from "../store/store.js";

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

function loadEnv(repoName: string): string[] {
  const project = getProjectBySlug(repoName);
  const vars = project ? getEnvVarsEnc(project.id) : [];

  const env = vars
    .filter((v) => v.key !== "PORT") // PORT is reserved; the container port mapping depends on it
    .map((v) => {
      try {
        return `${v.key}=${decrypt(v.value_enc)}`;
      } catch {
        throw new Error(`Could not decrypt environment variable ${v.key}. Set it again in the project settings.`);
      }
    });

  env.push("PORT=8080");
  return env;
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

export async function runContainer(imageTag: string, repoName:string, jobId: string): Promise<RunResult>{
    
    const containerName = `krane-${repoName}`;
    await removeExistingContainer(containerName, jobId);

    const container = await docker.createContainer({
        name: containerName,
        Image: imageTag,
        Env: loadEnv(repoName), 
        ExposedPorts:{"8080/tcp":{}},
        Labels: { "krane.managed": "true", "krane.slug": repoName },
        HostConfig:{
            PortBindings:{"8080/tcp":[{HostPort:"0"}]},
            ...resourceLimits()
        }
    })

    await container.start();

    const info = await container.inspect();
    const hostPort = info.NetworkSettings.Ports["8080/tcp"][0].HostPort;

    console.log(`[${jobId}] Container started: ${container.id.slice(0, 12)} -> localhost:${hostPort}`);

    return { containerId: container.id, hostPort: parseInt(hostPort) };
}