import { describe, it, expect, beforeEach } from "vitest";
import {
  resetDatabaseForTests, upsertUser, createProject, recordDeployment, getDeploymentsByUser,
  getAllDeployments, markPreviousDeploymentsReplaced, deleteProject, getProject, setEnvVar, listEnvKeys,
  upsertPreview, getPreview, countOpenPreviews, closePreview, getProjectByDeploymentName,
  createBuild, setBuildStatus, finishBuild, appendBuildLog, getBuildLog, getBuild, getBuildsByProject,
  pruneBuildLogs, hasBuildInProgress, failInterruptedBuilds,
  createSession, getUserBySession, deleteSession, type Project,
} from "./store.js";

let githubId = 1;
let repoId = 1000;

function user(login = "alice") {
  return upsertUser({ githubId: githubId++, login, name: null, email: null, avatarUrl: null, tokenEnc: "enc" });
}

function project(userId: number, slug: string): Project {
  return createProject({
    userId,
    githubRepoId: repoId++,
    fullName: `owner/${slug}`,
    slug,
    cloneUrl: `https://github.com/owner/${slug}.git`,
    branch: "main",
    webhookId: 1,
  });
}

function deploy(p: Project, sha: string, repoName = p.slug) {
  markPreviousDeploymentsReplaced(repoName);
  return recordDeployment({
    repoName,
    commitSha: sha,
    imageTag: `krane/${repoName}:${sha}`,
    containerId: `container-${repoName}-${sha}`,
    containerName: `krane-${repoName}`,
    hostPort: 32768,
    projectId: p.id,
  });
}

function finishedBuild(projectId: number, logLines: number) {
  const id = createBuild({ projectId, jobId: "job", commitSha: "abc1234", source: "push" });
  for (let i = 0; i < logLines; i++) appendBuildLog(id, i, `line ${i}\n`);
  finishBuild(id, { status: "live" });
  return id;
}

beforeEach(() => resetDatabaseForTests());

describe("ownership", () => {
  it("only returns a user's own deployments", () => {
    const alice = user("alice");
    const bob = user("bob");
    deploy(project(alice.id, "alice-app"), "aaa1111");
    deploy(project(bob.id, "bob-app"), "bbb2222");

    expect(getDeploymentsByUser(alice.id).map((d) => d.repo_name)).toEqual(["alice-app"]);
    expect(getDeploymentsByUser(bob.id).map((d) => d.repo_name)).toEqual(["bob-app"]);
  });
});

describe("deployments", () => {
  it("keeps exactly one running row per app, and leaves other apps alone", () => {
    const u = user();
    const a = project(u.id, "app-a");
    const b = project(u.id, "app-b");
    deploy(a, "a1");
    deploy(b, "b1");
    deploy(a, "a2");

    const rows = getAllDeployments();
    const running = (name: string) => rows.filter((d) => d.repo_name === name && d.status === "running");
    expect(running("app-a")).toHaveLength(1);
    expect(running("app-a")[0].commit_sha).toBe("a2");
    expect(running("app-b")).toHaveLength(1); // untouched by app-a's redeploy
  });

  it("a preview deploying never replaces the production deployment", () => {
    const p = project(user().id, "app");
    deploy(p, "prod1");
    deploy(p, "pr1", "app-pr-1");

    const prod = getAllDeployments().filter((d) => d.repo_name === "app");
    expect(prod).toHaveLength(1);
    expect(prod[0].status).toBe("running");
  });
});

describe("deleteProject", () => {
  it("removes everything that depends on the project without a constraint error", () => {
    const p = project(user().id, "app");
    setEnvVar(p.id, "KEY", "encrypted");
    upsertPreview({ projectId: p.id, prNumber: 1, name: "app-pr-1", branch: "feature", headSha: "abc" });
    const buildId = finishedBuild(p.id, 2);

    expect(() => deleteProject(p.id)).not.toThrow();
    expect(getProject(p.id)).toBeUndefined();
    expect(listEnvKeys(p.id)).toEqual([]);
    expect(getPreview(p.id, 1)).toBeUndefined();
    expect(getBuildsByProject(p.id)).toEqual([]);
    expect(getBuildLog(buildId)).toBe("");
  });
});

describe("previews", () => {
  it("updates a PR's preview in place instead of adding a duplicate", () => {
    const p = project(user().id, "app");
    upsertPreview({ projectId: p.id, prNumber: 4, name: "app-pr-4", branch: "feature", headSha: "old" });
    upsertPreview({ projectId: p.id, prNumber: 4, name: "app-pr-4", branch: "feature", headSha: "new" });

    expect(countOpenPreviews(p.id)).toBe(1);
    expect(getPreview(p.id, 4)!.head_sha).toBe("new");
  });

  it("frees the slot when a preview closes, and takes it again on reopen", () => {
    const p = project(user().id, "app");
    upsertPreview({ projectId: p.id, prNumber: 4, name: "app-pr-4", branch: "feature", headSha: "a" });
    closePreview(getPreview(p.id, 4)!.id);

    expect(countOpenPreviews(p.id)).toBe(0);
    expect(getPreview(p.id, 4)!.closed_at).not.toBeNull();

    upsertPreview({ projectId: p.id, prNumber: 4, name: "app-pr-4", branch: "feature", headSha: "b" });
    expect(getPreview(p.id, 4)).toMatchObject({ state: "open", closed_at: null });
  });

  it("resolves a deployment name to its project, for production and for previews", () => {
    const p = project(user().id, "app");
    upsertPreview({ projectId: p.id, prNumber: 3, name: "app-pr-3", branch: "feature", headSha: "a" });

    expect(getProjectByDeploymentName("app")!.id).toBe(p.id);
    expect(getProjectByDeploymentName("app-pr-3")!.id).toBe(p.id);
    expect(getProjectByDeploymentName("nope")).toBeUndefined();
  });
});

describe("build log pruning", () => {
  it("keeps the newest builds' logs and prunes older finished ones", () => {
    const p = project(user().id, "app");
    const ids = [1, 2, 3, 4, 5].map(() => finishedBuild(p.id, 2));

    expect(pruneBuildLogs(2)).toEqual({ builds: 3, lines: 6 });
    for (const id of ids.slice(0, 3)) {
      expect(getBuildLog(id)).toBe("");
      expect(getBuild(id)!.log_pruned).toBe(1);
    }
    for (const id of ids.slice(3)) {
      expect(getBuildLog(id)).toContain("line 0");
      expect(getBuild(id)!.log_pruned).toBe(0);
    }
    expect(pruneBuildLogs(2)).toEqual({ builds: 0, lines: 0 }); // repeating is harmless
  });

  it("never prunes a build that is still running, however old it is", () => {
    const p = project(user().id, "app");
    const running = createBuild({ projectId: p.id, jobId: "job", commitSha: "abc1234", source: "push" });
    appendBuildLog(running, 0, "still going\n");
    setBuildStatus(running, "building");
    const done = [1, 2, 3].map(() => finishedBuild(p.id, 1));

    pruneBuildLogs(1);

    expect(getBuildLog(running)).toBe("still going\n");
    expect(getBuild(running)!.log_pruned).toBe(0);
    expect(getBuildLog(done[0])).toBe("");
    expect(getBuildLog(done[1])).toBe("");
    expect(getBuildLog(done[2])).toContain("line 0");
  });

  it("counts the newest builds per project independently", () => {
    const u = user();
    const a = project(u.id, "app-a");
    const b = project(u.id, "app-b");
    [1, 2, 3, 4].forEach(() => finishedBuild(a.id, 1));
    [1, 2].forEach(() => finishedBuild(b.id, 1));

    expect(pruneBuildLogs(2).builds).toBe(2); // only app-a's two oldest
  });
});

describe("build state", () => {
  it("reports in-progress builds, and fails any left over by a dead worker", () => {
    const p = project(user().id, "app");
    expect(hasBuildInProgress()).toBe(false);

    const id = createBuild({ projectId: p.id, jobId: "job", commitSha: "abc1234", source: "push" });
    expect(hasBuildInProgress()).toBe(true);

    expect(failInterruptedBuilds()).toBe(1);
    expect(getBuild(id)!.status).toBe("failed");
    expect(hasBuildInProgress()).toBe(false);
  });
});

describe("sessions", () => {
  it("returns the user for a live session, hides the token column, and ignores expired sessions", () => {
    const u = user("alice");
    const live = createSession(u.id, 60_000);
    const expired = createSession(u.id, -1_000);

    const found = getUserBySession(live)!;
    expect(found.login).toBe("alice");
    expect(found.has_repo_access).toBe(1);
    expect(Object.keys(found)).not.toContain("github_token_enc"); // never sent to the browser
    expect(getUserBySession(expired)).toBeUndefined();

    deleteSession(live);
    expect(getUserBySession(live)).toBeUndefined();
  });
});