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

export async function runContainer(imageTag: string, repoName:string, jobId: string): Promise<RunResult>{
    
    const containerName = `krane-${repoName}`;
    await removeExistingContainer(containerName, jobId);

    const container = await docker.createContainer({
        name: containerName,
        Image: imageTag,
        Env: loadEnv(repoName), 
        ExposedPorts:{"8080/tcp":{}},
        HostConfig:{
            PortBindings:{"8080/tcp":[{HostPort:"0"}]}
        }
    })

    await container.start();

    const info = await container.inspect();
    const hostPort = info.NetworkSettings.Ports["8080/tcp"][0].HostPort;

    console.log(`[${jobId}] Container started: ${container.id.slice(0, 12)} -> localhost:${hostPort}`);

    return { containerId: container.id, hostPort: parseInt(hostPort) };
}