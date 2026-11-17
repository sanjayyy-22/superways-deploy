import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// A tiny stand-in for the Docker daemon. Tests set up containers and images in these maps.
const fake = vi.hoisted(() => ({
  containers: new Map<string, { running: boolean; port?: number; nextPort: number; failStart?: boolean }>(),
  images: new Set<string>(),
  started: [] as string[],
}));

vi.mock("dockerode", () => {
  class FakeDocker {
    getContainer(id: string) {
      return {
        inspect: async () => {
          const c = fake.containers.get(id);
          if (!c) throw Object.assign(new Error("no such container"), { statusCode: 404 });
          return {
            State: { Running: c.running },
            // like real Docker, a stopped container has no published port until it starts
            NetworkSettings: { Ports: c.running && c.port ? { "8080/tcp": [{ HostPort: String(c.port) }] } : {} },
          };
        },
        start: async () => {
          const c = fake.containers.get(id);
          if (!c) throw Object.assign(new Error("no such container"), { statusCode: 404 });
          if (c.failStart) throw new Error("cannot start");
          c.running = true;
          c.port = c.nextPort; // a fresh host port on every start, like Docker's dynamic mapping
          fake.started.push(id);
        },
      };
    }
    getImage(tag: string) {
      return {
        inspect: async () => {
          if (!fake.images.has(tag)) throw Object.assign(new Error("no such image"), { statusCode: 404 });
          return {};
        },
      };
    }
  }
  return { default: FakeDocker };
});

vi.mock("../deploy/deploy.js", () => ({ runContainer: vi.fn() }));

import { reconcileDeployments } from "./reconcile.js";
import { runContainer } from "../deploy/deploy.js";
import {
  resetDatabaseForTests, upsertUser, createProject, recordDeployment,
  markPreviousDeploymentsReplaced, getDeployment, type Project,
} from "../store/store.js";

let project: Project;

function deploy(name: string, containerId: string, port = 32768): number {
  markPreviousDeploymentsReplaced(name);
  return recordDeployment({
    repoName: name, commitSha: "abc1234", imageTag: `krane/${name}:abc1234`,
    containerId, containerName: `krane-${name}`, hostPort: port, projectId: project.id,
  });
}
const row = (id: number) => getDeployment(id)!;
const container = (id: string, c: { running: boolean; port?: number; nextPort?: number; failStart?: boolean }) =>
  fake.containers.set(id, { nextPort: 40001, ...c });

beforeEach(() => {
  resetDatabaseForTests();
  fake.containers.clear();
  fake.images.clear();
  fake.started.length = 0;
  vi.mocked(runContainer).mockReset();
  for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation(() => {});
  const owner = upsertUser({ githubId: 1, login: "owner", name: null, email: null, avatarUrl: null, tokenEnc: "enc" });
  project = createProject({
    userId: owner.id, githubRepoId: 1001, fullName: "owner/app", slug: "app",
    cloneUrl: "https://github.com/owner/app.git", branch: "main", webhookId: 1,
  });
});
afterEach(() => vi.restoreAllMocks());

describe("reconcileDeployments", () => {
  it("leaves a healthy container alone", async () => {
    container("c1", { running: true, port: 32768 });
    const id = deploy("app", "c1", 32768);

    await reconcileDeployments();

    expect(row(id)).toMatchObject({ status: "running", container_id: "c1", host_port: 32768 });
    expect(fake.started).toEqual([]);
    expect(runContainer).not.toHaveBeenCalled();
  });

  it("corrects a saved port that has drifted from the real one", async () => {
    container("c1", { running: true, port: 32999 });
    const id = deploy("app", "c1", 11111);

    await reconcileDeployments();

    expect(row(id)).toMatchObject({ status: "running", container_id: "c1", host_port: 32999 });
  });

  it("starts a stopped container in place and saves its new port", async () => {
    container("c1", { running: false, nextPort: 40123 });
    const id = deploy("app", "c1", 32768);

    await reconcileDeployments();

    expect(row(id)).toMatchObject({ status: "running", container_id: "c1", host_port: 40123 });
    expect(fake.started).toEqual(["c1"]);
    expect(runContainer).not.toHaveBeenCalled();
  });

  it("recreates a missing container from its image", async () => {
    fake.images.add("krane/app:abc1234");
    vi.mocked(runContainer).mockResolvedValue({ containerId: "c2", hostPort: 41000 });
    const id = deploy("app", "gone", 32768);

    await reconcileDeployments();

    expect(runContainer).toHaveBeenCalledWith("krane/app:abc1234", "app", expect.stringContaining("reconcile-"));
    expect(row(id)).toMatchObject({ status: "running", container_id: "c2", host_port: 41000 });
  });

  it("marks a deployment failed when both the container and its image are gone", async () => {
    const id = deploy("app", "gone", 32768);

    await reconcileDeployments();

    expect(row(id).status).toBe("failed");
    expect(runContainer).not.toHaveBeenCalled();
  });

  it("only looks at running deployments", async () => {
    const old = deploy("app", "old-container");
    container("c2", { running: true, port: 32768 });
    deploy("app", "c2"); // replaces the first one

    await reconcileDeployments();

    expect(row(old).status).toBe("replaced");
    expect(runContainer).not.toHaveBeenCalled();
  });

  it("keeps going when one deployment cannot be repaired", async () => {
    const a = deploy("a", "ca");
    const b = deploy("b", "cb");
    container("ca", { running: false, failStart: true });
    container("cb", { running: false, nextPort: 40500 });

    await expect(reconcileDeployments()).resolves.toBeUndefined();

    expect(row(b)).toMatchObject({ status: "running", host_port: 40500 });
    expect(row(a)).toMatchObject({ status: "running", container_id: "ca", host_port: 32768 }); // left for the health checker
  });

  it("is safe to run twice", async () => {
    container("c1", { running: false, nextPort: 40001 });
    deploy("app", "c1");

    await reconcileDeployments();
    await reconcileDeployments();

    expect(fake.started).toEqual(["c1"]); // the second pass found it already running
  });
});