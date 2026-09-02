import { generateDockerFile } from "./dockerfile-templates.js";
import Docker from "dockerode";
import fs from "fs/promises"
import path from "path";
import tar from "tar-fs";
import type { DetectionResult } from "../detector/detector.js";
import { Readable } from "stream";

const docker = new Docker();

export async function buildDockerImage(repoDir: string, detection: DetectionResult, imageTag: string, jobId: number|string) : Promise<void>{

    if(detection.runtime != "dockerfile"){
        const dockerFileName = generateDockerFile(detection.runtime);
        await fs.writeFile(path.join(repoDir, "Dockerfile"),dockerFileName);
        console.log(`[${jobId}] Generated Dockerfile for runtime: ${detection.runtime}`);
    }
  
    const buildContext = tar.pack(repoDir) as unknown as Readable;
    const stream = await docker.buildImage(buildContext, { t: imageTag });
    console.log(`[${jobId}] Started building Docker image: ${imageTag}`);

    await new Promise<void>((resolve, reject)=>{
      docker.modem.followProgress(
        stream,
        (error: Error | null) => (error ? reject(error) : resolve()),
        (event: any) => {
          if(event.stream){
            process.stdout.write(`[${jobId}] ${event.stream}`);
          }
          if (event.error) console.error(`[${jobId}] Build error: ${event.error}`);
        }
      )
    })
    console.log(`[${jobId}] Image built: ${imageTag}`);
}

