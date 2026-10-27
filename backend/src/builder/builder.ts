import { generateDockerFile } from "./dockerfile-templates.js";
import Docker from "dockerode";
import fs from "fs/promises"
import path from "path";
import tar from "tar-fs";
import type { DetectionResult } from "../detector/detector.js";
import { Readable } from "stream";

const docker = new Docker();

export async function buildDockerImage(
  repoDir: string,
  detection: DetectionResult,
  imageTag: string,
  log: (text: string) => void
): Promise<void> {
  if (detection.runtime !== "dockerfile") {
    const dockerfileContent = generateDockerFile(detection.runtime);
    await fs.writeFile(path.join(repoDir, "Dockerfile"), dockerfileContent);
    log(`Generated Dockerfile for runtime: ${detection.runtime}`);
  }

  const buildContext = tar.pack(repoDir) as unknown as Readable;
  const stream = await docker.buildImage(buildContext, { t: imageTag });

  await new Promise<void>((resolve, reject) => {
    docker.modem.followProgress(
      stream,
      (err: Error | null) => (err ? reject(err) : resolve()),
      (event: any) => {
        if (event.stream) log(event.stream);
        if (event.error) log(`Build error: ${event.error}`);
      }
    );
  });

  log(`Image built: ${imageTag}`);
}

