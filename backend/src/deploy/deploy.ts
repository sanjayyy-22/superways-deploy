import Docker from "dockerode";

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

export async function runContainer(imageTag: string, repoName:string, jobId: string): Promise<RunResult>{
    
    const containerName = `krane-${repoName}`;
    await removeExistingContainer(containerName, jobId);

    const container = await docker.createContainer({
        name: containerName,
        Image: imageTag,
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