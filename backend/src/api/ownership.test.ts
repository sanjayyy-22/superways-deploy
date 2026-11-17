import { describe, it, expect, beforeEach, vi } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import request from "supertest";

vi.mock("../worker/queue.js", () => ({ buildQueue: { add: vi.fn() } }));
vi.mock("../deploy/deploy.js", () => ({ removeExistingContainer: vi.fn(), runContainer: vi.fn() }));
vi.mock("../github.js", () => ({
  GitHubAuthError: class GitHubAuthError extends Error {},
  getBranchHeadSha: vi.fn(),
  getRepoById: vi.fn(),
  listRepos: vi.fn(),
  upsertWebhook: vi.fn(),
  deleteWebhook: vi.fn(),
  setWebhookEvents: vi.fn(),
}));
vi.mock("dockerode", () => ({
  default: class {
    getImage() { return { inspect: async () => ({}) }; }
    getContainer() { return { inspect: async () => ({}) }; }
  },
}));

import { authRouter } from "./auth.js";
import { projectsRouter } from "./projects.js";
import { projectEnvRouter } from "./project-env.js";
import { buildsRouter } from "./builds.js";
import { deployActionsRouter } from "./deploy-action.js";
import { buildQueue } from "../worker/queue.js";
import { removeExistingContainer } from "../deploy/deploy.js";
import { getBranchHeadSha, deleteWebhook } from "../github.js";
import { encrypt } from "../crypto.js";
import {
  resetDatabaseForTests, upsertUser, createSession, createProject, recordDeployment,
  markPreviousDeploymentsReplaced, setEnvVar, createBuild, finishBuild, appendBuildLog,
  getProject, listEnvKeys, type Project,
} from "../store/store.js";

const app = express();
app.use(cookieParser());
app.use(authRouter);
app.use(projectsRouter);
app.use(projectEnvRouter);
app.use(buildsRouter);
app.use(deployActionsRouter);

let alice: string; // session ids
let bob: string;
let p: Project; // alice's project
let buildId: number;
let replacedId: number;
let liveId: number;

beforeEach(() => {
  resetDatabaseForTests();
  vi.mocked(buildQueue.add).mockReset().mockResolvedValue({ id: "1" } as any);
  vi.mocked(removeExistingContainer).mockReset();
  vi.mocked(deleteWebhook).mockReset().mockResolvedValue(undefined);
  vi.mocked(getBranchHeadSha).mockReset().mockResolvedValue("a".repeat(40));

  const a = upsertUser({ githubId: 1, login: "alice", name: null, email: null, avatarUrl: null, tokenEnc: encrypt("gho_alice") });
  const b = upsertUser({ githubId: 2, login: "bob", name: null, email: null, avatarUrl: null, tokenEnc: encrypt("gho_bob") });
  alice = createSession(a.id, 60_000);
  bob = createSession(b.id, 60_000);

  p = createProject({
    userId: a.id, githubRepoId: 1001, fullName: "alice/app", slug: "alice-app",
    cloneUrl: "https://github.com/alice/app.git", branch: "main", webhookId: 7,
  });
  setEnvVar(p.id, "SECRET_KEY", encrypt("super-secret-value"));

  buildId = createBuild({ projectId: p.id, jobId: "1", commitSha: "abc1234", source: "push" });
  appendBuildLog(buildId, 0, "log line\n");
  finishBuild(buildId, { status: "live" });

  const deploy = (sha: string) =>
    recordDeployment({
      repoName: "alice-app", commitSha: sha, imageTag: `krane/alice-app:${sha}`, containerId: `c-${sha}`,
      containerName: "krane-alice-app", hostPort: 32768, projectId: p.id,
    });
  replacedId = deploy("aaa1111");
  markPreviousDeploymentsReplaced("alice-app");
  liveId = deploy("bbb2222");
});

type Case = { name: string; method: "get" | "post" | "put" | "delete"; url: () => string; body?: object; ok: number };

// every route that reads or changes one project's data
const cases: Case[] = [
  { name: "list builds", method: "get", url: () => `/api/projects/${p.id}/builds`, ok: 200 },
  { name: "read a build log", method: "get", url: () => `/api/builds/${buildId}/logs`, ok: 200 },
  { name: "list env keys", method: "get", url: () => `/api/projects/${p.id}/env`, ok: 200 },
  { name: "set an env var", method: "put", url: () => `/api/projects/${p.id}/env`, body: { key: "NEW_KEY", value: "v" }, ok: 200 },
  { name: "delete an env var", method: "delete", url: () => `/api/projects/${p.id}/env/SECRET_KEY`, ok: 200 },
  { name: "change the app port", method: "put", url: () => `/api/projects/${p.id}/port`, body: { port: 3000 }, ok: 200 },
  { name: "list previews", method: "get", url: () => `/api/projects/${p.id}/previews`, ok: 200 },
  { name: "deploy now", method: "post", url: () => `/api/projects/${p.id}/deploy`, ok: 202 },
  { name: "roll back", method: "post", url: () => `/api/deployments/${replacedId}/rollback`, ok: 202 },
  { name: "remove the project", method: "delete", url: () => `/api/projects/${p.id}`, ok: 200 },
];

function call(c: Case, session?: string) {
  let req = request(app)[c.method](c.url());
  if (session) req = req.set("Cookie", `sd_session=${session}`);
  if (c.body) req = req.send(c.body);
  return req;
}

describe("access control", () => {
  it.each(cases)("$name: refuses anonymous requests", async (c) => {
    expect((await call(c)).status).toBe(401);
  });

  it.each(cases)("$name: hides another user's project as not found", async (c) => {
    expect((await call(c, bob)).status).toBe(404);
  });

  it.each(cases)("$name: works for the owner", async (c) => {
    expect((await call(c, alice)).status).toBe(c.ok);
  });

  it("another user's attempts change nothing", async () => {
    for (const c of cases) await call(c, bob);

    expect(getProject(p.id)).toBeDefined();
    expect(getProject(p.id)!.app_port).toBe(8080);
    expect(listEnvKeys(p.id).map((e) => e.key)).toEqual(["SECRET_KEY"]);
    expect(buildQueue.add).not.toHaveBeenCalled();
    expect(removeExistingContainer).not.toHaveBeenCalled();
    expect(deleteWebhook).not.toHaveBeenCalled();
  });

  it("answers an unknown id with 404, not a server error", async () => {
    for (const url of ["/api/projects/999999/builds", "/api/builds/999999/logs"]) {
      expect((await request(app).get(url).set("Cookie", `sd_session=${alice}`)).status).toBe(404);
    }
    expect((await request(app).post("/api/deployments/999999/rollback").set("Cookie", `sd_session=${alice}`)).status).toBe(404);
  });
});

describe("secrets", () => {
  it("never sends environment variable values to the browser", async () => {
    const res = await request(app).get(`/api/projects/${p.id}/env`).set("Cookie", `sd_session=${alice}`);

    expect(res.body).toHaveLength(1);
    expect(Object.keys(res.body[0]).sort()).toEqual(["key", "updated_at"]);
    expect(JSON.stringify(res.body)).not.toContain("super-secret-value");
  });

  it("returns the current user without the stored token", async () => {
    expect((await request(app).get("/api/me")).status).toBe(401);

    const res = await request(app).get("/api/me").set("Cookie", `sd_session=${alice}`);
    expect(res.body.login).toBe("alice");
    expect(res.body.has_repo_access).toBe(1);
    expect(Object.keys(res.body)).not.toContain("github_token_enc");
    expect(JSON.stringify(res.body)).not.toContain("gho_");
  });
});

describe("input checks", () => {
  const put = (path: string, body: object) =>
    request(app).put(path).set("Cookie", `sd_session=${alice}`).send(body);

  it("rejects bad environment variable keys and values", async () => {
    for (const body of [{ key: "bad-key", value: "x" }, { key: "PORT", value: "9999" }, { key: "OK", value: 5 }]) {
      expect((await put(`/api/projects/${p.id}/env`, body)).status).toBe(400);
    }
    expect(listEnvKeys(p.id).map((e) => e.key)).toEqual(["SECRET_KEY"]);
  });

  it("rejects invalid ports and leaves the saved one unchanged", async () => {
    for (const port of [0, 70000, -1, 3.5, "3000", null]) {
      expect((await put(`/api/projects/${p.id}/port`, { port })).status).toBe(400);
    }
    expect(getProject(p.id)!.app_port).toBe(8080);
  });
});

describe("deploy actions", () => {
  it("deploy now queues the project's own latest commit", async () => {
    await request(app).post(`/api/projects/${p.id}/deploy`).set("Cookie", `sd_session=${alice}`);

    expect(buildQueue.add).toHaveBeenCalledWith("build", expect.objectContaining({
      projectId: p.id, repoName: "alice-app", commitSha: "a".repeat(40), source: "manual",
    }));
  });

  it("refuses to roll back to the deployment that is already live", async () => {
    const res = await request(app).post(`/api/deployments/${liveId}/rollback`).set("Cookie", `sd_session=${alice}`);

    expect(res.status).toBe(409);
    expect(buildQueue.add).not.toHaveBeenCalled();
  });

  it("rolls back under the deployment's own name", async () => {
    await request(app).post(`/api/deployments/${replacedId}/rollback`).set("Cookie", `sd_session=${alice}`);

    expect(buildQueue.add).toHaveBeenCalledWith("rollback", { projectId: p.id, deploymentId: replacedId, repoName: "alice-app" });
  });
});