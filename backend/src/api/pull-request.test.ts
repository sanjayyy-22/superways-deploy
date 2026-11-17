import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("../worker/queue.js", () => ({ buildQueue: { add: vi.fn() } }));

import { buildQueue } from "../worker/queue.js";
import { handlePullRequestEvent } from "./pull-request.js";
import {
  resetDatabaseForTests, upsertUser, createProject, setProjectPreviews, getProject, getPreview, type Project,
} from "../store/store.js";

const add = vi.mocked(buildQueue.add);
let project: Project;

// the parts of GitHub's pull_request payload the handler reads
function pr(action: string, number: number, opts: { sha?: string; forkRepoId?: number } = {}) {
  return {
    action,
    repository: { id: 1001 },
    pull_request: {
      number,
      head: {
        ref: `feature-${number}`,
        sha: opts.sha ?? "a".repeat(39) + String(number % 10),
        repo: { id: opts.forkRepoId ?? 1001 },
      },
    },
  };
}

beforeEach(() => {
  resetDatabaseForTests();
  add.mockReset();
  const owner = upsertUser({ githubId: 1, login: "owner", name: null, email: null, avatarUrl: null, tokenEnc: "enc" });
  const created = createProject({
    userId: owner.id, githubRepoId: 1001, fullName: "owner/repo", slug: "owner-repo",
    cloneUrl: "https://github.com/owner/repo.git", branch: "main", webhookId: 1,
  });
  setProjectPreviews(created.id, true);
  project = getProject(created.id)!;
});

describe("opening and updating pull requests", () => {
  it("does nothing when previews are off", async () => {
    setProjectPreviews(project.id, false);
    const off = getProject(project.id)!;

    expect(await handlePullRequestEvent(off, pr("opened", 12))).toBe("Previews are off for this project");
    expect(add).not.toHaveBeenCalled();
    expect(getPreview(project.id, 12)).toBeUndefined();
  });

  it("ignores actions that don't change the code", async () => {
    expect(await handlePullRequestEvent(project, pr("labeled", 12))).toMatch(/Ignored pull_request action: labeled/);
    expect(add).not.toHaveBeenCalled();
  });

  it("never builds a pull request from a fork", async () => {
    expect(await handlePullRequestEvent(project, pr("opened", 12, { forkRepoId: 2002 }))).toMatch(/forks/);
    expect(add).not.toHaveBeenCalled();
    expect(getPreview(project.id, 12)).toBeUndefined();
  });

  it("builds a preview for an opened pull request, under its own name", async () => {
    const result = await handlePullRequestEvent(project, pr("opened", 12, { sha: "f".repeat(40) }));

    expect(result).toBe("Preview queued: owner-repo-pr-12 at fffffff");
    expect(add).toHaveBeenCalledTimes(1);
    expect(add).toHaveBeenCalledWith("build", expect.objectContaining({
      projectId: project.id,
      repoName: "owner-repo-pr-12",
      branch: "feature-12",
      commitSha: "f".repeat(40),
      source: "preview",
    }));
    expect(getPreview(project.id, 12)!.state).toBe("open");
  });

  it("rebuilds the same preview when the pull request is updated", async () => {
    await handlePullRequestEvent(project, pr("opened", 12, { sha: "1".repeat(40) }));
    await handlePullRequestEvent(project, pr("synchronize", 12, { sha: "2".repeat(40) }));

    expect(add).toHaveBeenCalledTimes(2);
    expect(getPreview(project.id, 12)!.head_sha).toBe("2".repeat(40));
  });

  it("refuses a preview name that would collide with another project", async () => {
    const other = upsertUser({ githubId: 2, login: "other", name: null, email: null, avatarUrl: null, tokenEnc: "enc" });
    createProject({
      userId: other.id, githubRepoId: 1002, fullName: "other/owner-repo-pr-7", slug: "owner-repo-pr-7",
      cloneUrl: "https://github.com/other/x.git", branch: "main", webhookId: 2,
    });

    expect(await handlePullRequestEvent(project, pr("opened", 7))).toMatch(/collides/);
    expect(add).not.toHaveBeenCalled();
  });
});

describe("the open preview cap", () => {
  it("allows five open previews and skips the sixth, but still updates existing ones", async () => {
    for (let n = 1; n <= 5; n++) await handlePullRequestEvent(project, pr("opened", n));
    expect(add).toHaveBeenCalledTimes(5);

    expect(await handlePullRequestEvent(project, pr("opened", 6))).toMatch(/already has 5 open previews/);
    expect(add).toHaveBeenCalledTimes(5);

    await handlePullRequestEvent(project, pr("synchronize", 3));
    expect(add).toHaveBeenCalledTimes(6);
  });

  it("frees a slot when a pull request closes, and counts a reopened one against the cap again", async () => {
    for (let n = 1; n <= 5; n++) await handlePullRequestEvent(project, pr("opened", n));
    await handlePullRequestEvent(project, pr("closed", 1));

    expect(await handlePullRequestEvent(project, pr("opened", 6))).toMatch(/Preview queued/);
    expect(await handlePullRequestEvent(project, pr("reopened", 1))).toMatch(/already has 5 open previews/);
  });
});

describe("closing pull requests", () => {
  it("removes the preview and queues its teardown", async () => {
    await handlePullRequestEvent(project, pr("opened", 1));
    const result = await handlePullRequestEvent(project, pr("closed", 1));

    expect(result).toBe("Preview removal queued: owner-repo-pr-1");
    expect(add).toHaveBeenLastCalledWith("teardown", { projectId: project.id, repoName: "owner-repo-pr-1" });
    expect(getPreview(project.id, 1)!.state).toBe("closed");
  });

  it("ignores a close for a pull request that has no open preview", async () => {
    expect(await handlePullRequestEvent(project, pr("closed", 99))).toBe("No open preview for this pull request");
    expect(add).not.toHaveBeenCalled();
  });

  it("cleans up even if previews were switched off in the meantime", async () => {
    await handlePullRequestEvent(project, pr("opened", 1));
    setProjectPreviews(project.id, false);
    const off = getProject(project.id)!;

    expect(await handlePullRequestEvent(off, pr("closed", 1))).toMatch(/removal queued/);
  });

  it("only tears a preview down once", async () => {
    await handlePullRequestEvent(project, pr("opened", 1));
    await handlePullRequestEvent(project, pr("closed", 1));
    const teardowns = add.mock.calls.filter(([name]) => name === "teardown").length;

    expect(await handlePullRequestEvent(project, pr("closed", 1))).toBe("No open preview for this pull request");
    expect(add.mock.calls.filter(([name]) => name === "teardown")).toHaveLength(teardowns);
  });
});