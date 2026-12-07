import fs from "fs/promises";
import path from "path";
async function fileExists(filePath) {
    try {
        await fs.access(filePath);
        return true;
    }
    catch {
        return false;
    }
}
export async function detectRuntime(repoDir) {
    const dockerfilePath = path.join(repoDir, "Dockerfile");
    if (await fileExists(dockerfilePath)) {
        return { runtime: "dockerfile", dockerfilePath };
    }
    if (await fileExists(path.join(repoDir, "package.json"))) {
        return { runtime: "node" };
    }
    if (await fileExists(path.join(repoDir, "go.mod"))) {
        return { runtime: "go" };
    }
    if ((await fileExists(path.join(repoDir, "requirements.txt"))) ||
        (await fileExists(path.join(repoDir, "pyproject.toml")))) {
        return { runtime: "python" };
    }
    throw new Error(`Could not detect runtime for ${repoDir} — no Dockerfile, package.json, go.mod, requirements.txt, or pyproject.toml found`);
}
//# sourceMappingURL=detector.js.map