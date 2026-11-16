import { describe, it, expect, afterEach } from "vitest";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { detectRuntime } from "./detector.js";

const dirs: string[] = [];

async function repoWith(...files: string[]) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "detect-"));
  dirs.push(dir);
  for (const file of files) await fs.writeFile(path.join(dir, file), "");
  return dir;
}

afterEach(async () => {
  while (dirs.length) await fs.rm(dirs.pop()!, { recursive: true, force: true });
});

describe("detectRuntime", () => {
  it("uses the repo's own Dockerfile when there is one", async () => {
    const dir = await repoWith("Dockerfile");
    expect(await detectRuntime(dir)).toEqual({ runtime: "dockerfile", dockerfilePath: path.join(dir, "Dockerfile") });
  });

  it("prefers a Dockerfile over language files", async () => {
    const dir = await repoWith("Dockerfile", "package.json", "go.mod");
    expect((await detectRuntime(dir)).runtime).toBe("dockerfile");
  });

  it("detects Node from package.json", async () => {
    expect((await detectRuntime(await repoWith("package.json"))).runtime).toBe("node");
  });

  it("detects Go from go.mod", async () => {
    expect((await detectRuntime(await repoWith("go.mod"))).runtime).toBe("go");
  });

  it("detects Python from requirements.txt", async () => {
    expect((await detectRuntime(await repoWith("requirements.txt"))).runtime).toBe("python");
  });

  it("detects Python from pyproject.toml", async () => {
    expect((await detectRuntime(await repoWith("pyproject.toml"))).runtime).toBe("python");
  });

  it("fails clearly when nothing is recognised", async () => {
    await expect(detectRuntime(await repoWith("README.md"))).rejects.toThrow(/Could not detect runtime/);
  });
});