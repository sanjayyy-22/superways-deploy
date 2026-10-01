import fs from "fs/promises";
import path from "path";

export type Runtime = "dockerfile" | "node" | "go" | "python";

export interface DetectionResult {
  runtime: Runtime;
  // For non-Dockerfile runtimes, we'll still generate a Dockerfile later (M7)
  dockerfilePath?: string;
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function detectRuntime(repoDir: string): Promise<DetectionResult> {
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

  if (
    (await fileExists(path.join(repoDir, "requirements.txt"))) ||
    (await fileExists(path.join(repoDir, "pyproject.toml")))
  ) {
    return { runtime: "python" };
  }

  throw new Error(
    `Could not detect runtime for ${repoDir} — no Dockerfile, package.json, go.mod, requirements.txt, or pyproject.toml found`
  );
}