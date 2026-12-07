import { generateDockerFile } from "./dockerfile-templates.js";
import Docker from "dockerode";
import fs from "fs/promises";
import path from "path";
import tar from "tar-fs";
const docker = new Docker();
export async function buildDockerImage(repoDir, detection, imageTag, log) {
    if (detection.runtime !== "dockerfile") {
        const dockerfileContent = generateDockerFile(detection.runtime);
        await fs.writeFile(path.join(repoDir, "Dockerfile"), dockerfileContent);
        log(`Generated Dockerfile for runtime: ${detection.runtime}`);
    }
    const buildContext = tar.pack(repoDir);
    const stream = await docker.buildImage(buildContext, { t: imageTag });
    await new Promise((resolve, reject) => {
        docker.modem.followProgress(stream, (err) => (err ? reject(err) : resolve()), (event) => {
            if (event.stream)
                log(event.stream);
            if (event.error)
                log(`Build error: ${event.error}`);
        });
    });
    log(`Image built: ${imageTag}`);
}
//# sourceMappingURL=builder.js.map