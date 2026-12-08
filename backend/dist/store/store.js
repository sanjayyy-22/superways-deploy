import Database from "better-sqlite3";
import path from "path";
import crypto from "crypto";
import { databasePath } from "../config.js";
import fs from "fs";
const DB_PATH = databasePath();
if (DB_PATH !== ":memory:") {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    console.log(`[data] database: ${DB_PATH}`); // every process prints this, so a mismatch is easy to spot
}
const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL"); // better concurrent read/write behavior, standard for SQLite in apps
db.exec(`
  CREATE TABLE IF NOT EXISTS deployments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    repo_name TEXT NOT NULL,
    commit_sha TEXT NOT NULL,
    image_tag TEXT NOT NULL,
    container_id TEXT NOT NULL,
    container_name TEXT NOT NULL,
    host_port INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'running',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )
`);
db.exec(`
  CREATE TABLE IF NOT EXISTS env_vars (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    key TEXT NOT NULL,
    value_enc TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (project_id, key),
    FOREIGN KEY (project_id) REFERENCES projects(id)
  )
`);
db.exec(`
  CREATE TABLE IF NOT EXISTS restart_attempts (
    deployment_id INTEGER NOT NULL,
    attempted_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (deployment_id) REFERENCES deployments(id)
  )
`);
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    github_id INTEGER NOT NULL UNIQUE,
    login TEXT NOT NULL,
    name TEXT,
    email TEXT,
    avatar_url TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    expires_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );
`);
db.exec(`
  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    github_repo_id INTEGER NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    clone_url TEXT NOT NULL,
    branch TEXT NOT NULL,
    webhook_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id)
  )
`);
db.exec(`
  CREATE TABLE IF NOT EXISTS previews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    pr_number INTEGER NOT NULL,
    name TEXT NOT NULL UNIQUE,
    branch TEXT NOT NULL,
    head_sha TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    closed_at TEXT,
    UNIQUE (project_id, pr_number),
    FOREIGN KEY (project_id) REFERENCES projects(id)
  )
`);
function addColumnIfMissing(table, column, ddl) {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all();
    if (!cols.some((c) => c.name === column)) {
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
    }
}
// addColumnIfMissing("users", "github_token_enc", "TEXT");
// addColumnIfMissing("projects", "previews_enabled", "INTEGER NOT NULL DEFAULT 0");
// addColumnIfMissing("builds", "log_pruned", "INTEGER NOT NULL DEFAULT 0");
export function setProjectPreviews(id, enabled) {
    db.prepare(`UPDATE projects SET previews_enabled = ? WHERE id = ?`).run(enabled ? 1 : 0, id);
}
// never `SELECT users.*`: that would send the encrypted token to the browser
const USER_COLUMNS = `users.id, users.github_id, users.login, users.name, users.email,
  users.avatar_url, users.created_at, (users.github_token_enc IS NOT NULL) AS has_repo_access`;
export function upsertUser(u) {
    db.prepare(`
    INSERT INTO users (github_id, login, name, email, avatar_url, github_token_enc)
    VALUES (@githubId, @login, @name, @email, @avatarUrl, @tokenEnc)
    ON CONFLICT(github_id) DO UPDATE SET
      login = excluded.login, name = excluded.name, email = excluded.email,
      avatar_url = excluded.avatar_url, github_token_enc = excluded.github_token_enc
  `).run(u);
    return db.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE github_id = ?`).get(u.githubId);
}
export function createSession(userId, ttlMs) {
    const id = crypto.randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + ttlMs).toISOString();
    db.prepare(`INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)`).run(id, userId, expiresAt);
    return id;
}
export function getUserBySession(sessionId) {
    return db.prepare(`
    SELECT ${USER_COLUMNS} FROM sessions
    JOIN users ON users.id = sessions.user_id
    WHERE sessions.id = ? AND sessions.expires_at > ?
  `).get(sessionId, new Date().toISOString());
}
export function deleteSession(sessionId) {
    db.prepare(`DELETE FROM sessions WHERE id = ?`).run(sessionId);
}
export function recordDeployment(data) {
    const info = db.prepare(`
    INSERT INTO deployments
      (repo_name, commit_sha, image_tag, container_id, container_name, host_port, status, project_id)
    VALUES
      (@repoName, @commitSha, @imageTag, @containerId, @containerName, @hostPort, 'running', @projectId)
  `).run(data);
    return Number(info.lastInsertRowid);
}
export function markPreviousDeploymentsReplaced(repoName) {
    db.prepare(`
    UPDATE deployments SET status = 'replaced'
    WHERE repo_name = ? AND status = 'running'
  `).run(repoName);
}
export function getLatestDeployment(repoName) {
    return db.prepare(`
    SELECT * FROM deployments
    WHERE repo_name = ? AND status = 'running'
    ORDER BY created_at DESC
    LIMIT 1
  `).get(repoName);
}
export function getAllDeployments() {
    return db.prepare(`SELECT * FROM deployments ORDER BY created_at DESC`).all();
}
export function markDeploymentFailed(deploymentId) {
    db.prepare(`UPDATE deployments SET status = 'failed' WHERE id = ?`).run(deploymentId);
}
export function recordRestartAttempt(deploymentId) {
    db.prepare(`INSERT INTO restart_attempts (deployment_id) VALUES (?)`).run(deploymentId);
}
export function getUserTokenEnc(userId) {
    const row = db
        .prepare(`SELECT github_token_enc FROM users WHERE id = ?`)
        .get(userId);
    return row?.github_token_enc ?? null;
}
export function createProject(p) {
    const info = db.prepare(`
    INSERT INTO projects (user_id, github_repo_id, full_name, slug, clone_url, branch, webhook_id)
    VALUES (@userId, @githubRepoId, @fullName, @slug, @cloneUrl, @branch, @webhookId)
  `).run(p);
    return db.prepare(`SELECT * FROM projects WHERE id = ?`).get(Number(info.lastInsertRowid));
}
export function getProjectByRepoId(githubRepoId) {
    return db.prepare(`SELECT * FROM projects WHERE github_repo_id = ?`).get(githubRepoId);
}
export function getProjectsByUser(userId) {
    return db.prepare(`SELECT * FROM projects WHERE user_id = ? ORDER BY created_at DESC`).all(userId);
}
export function getProject(id) {
    return db.prepare(`SELECT * FROM projects WHERE id = ?`).get(id);
}
export function getDeploymentsByUser(userId) {
    return db.prepare(`
    SELECT d.* FROM deployments d
    JOIN projects p ON p.id = d.project_id
    WHERE p.user_id = ?
    ORDER BY d.id DESC
  `).all(userId);
}
export function getDeployment(id) {
    return db.prepare(`SELECT * FROM deployments WHERE id = ?`).get(id);
}
export function deleteProject(id) {
    db.prepare(`DELETE FROM previews WHERE project_id = ?`).run(id);
    db.prepare(`DELETE FROM build_logs WHERE build_id IN (SELECT id FROM builds WHERE project_id = ?)`).run(id);
    db.prepare(`DELETE FROM builds WHERE project_id = ?`).run(id);
    db.prepare(`DELETE FROM env_vars WHERE project_id = ?`).run(id);
    db.prepare(`DELETE FROM projects WHERE id = ?`).run(id);
}
export function markProjectDeploymentsStopped(projectId) {
    db.prepare(`UPDATE deployments SET status = 'stopped' WHERE project_id = ? AND status = 'running'`).run(projectId);
}
export function listEnvKeys(projectId) {
    return db.prepare(`SELECT key, updated_at FROM env_vars WHERE project_id = ? ORDER BY key`)
        .all(projectId);
}
export function setEnvVar(projectId, key, valueEnc) {
    db.prepare(`
    INSERT INTO env_vars (project_id, key, value_enc) VALUES (?, ?, ?)
    ON CONFLICT(project_id, key) DO UPDATE SET value_enc = excluded.value_enc, updated_at = datetime('now')
  `).run(projectId, key, valueEnc);
}
export function deleteEnvVar(projectId, key) {
    return db.prepare(`DELETE FROM env_vars WHERE project_id = ? AND key = ?`).run(projectId, key).changes > 0;
}
export function getProjectBySlug(slug) {
    return db.prepare(`SELECT * FROM projects WHERE slug = ?`).get(slug);
}
export function getEnvVarsEnc(projectId) {
    return db.prepare(`SELECT key, value_enc FROM env_vars WHERE project_id = ? ORDER BY key`)
        .all(projectId);
}
db.exec(`
  CREATE TABLE IF NOT EXISTS builds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    job_id TEXT,
    commit_sha TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'push',
    status TEXT NOT NULL DEFAULT 'queued',
    error TEXT,
    deployment_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    finished_at TEXT,
    FOREIGN KEY (project_id) REFERENCES projects(id)
  );
  CREATE TABLE IF NOT EXISTS build_logs (
    build_id INTEGER NOT NULL,
    seq INTEGER NOT NULL,
    text TEXT NOT NULL,
    PRIMARY KEY (build_id, seq),
    FOREIGN KEY (build_id) REFERENCES builds(id)
  );
`);
addColumnIfMissing("users", "github_token_enc", "TEXT");
addColumnIfMissing("deployments", "project_id", "INTEGER");
addColumnIfMissing("projects", "previews_enabled", "INTEGER NOT NULL DEFAULT 0");
addColumnIfMissing("projects", "app_port", "INTEGER NOT NULL DEFAULT 8080");
addColumnIfMissing("builds", "log_pruned", "INTEGER NOT NULL DEFAULT 0");
export function getPreview(projectId, prNumber) {
    return db.prepare(`SELECT * FROM previews WHERE project_id = ? AND pr_number = ?`)
        .get(projectId, prNumber);
}
export function countOpenPreviews(projectId) {
    const row = db.prepare(`SELECT COUNT(*) AS n FROM previews WHERE project_id = ? AND state = 'open'`)
        .get(projectId);
    return row.n;
}
export function upsertPreview(p) {
    db.prepare(`
    INSERT INTO previews (project_id, pr_number, name, branch, head_sha)
    VALUES (@projectId, @prNumber, @name, @branch, @headSha)
    ON CONFLICT(project_id, pr_number) DO UPDATE SET
      branch = excluded.branch, head_sha = excluded.head_sha,
      state = 'open', updated_at = datetime('now'), closed_at = NULL
  `).run(p);
}
export function createBuild(b) {
    const info = db.prepare(`
    INSERT INTO builds (project_id, job_id, commit_sha, source)
    VALUES (@projectId, @jobId, @commitSha, @source)
  `).run(b);
    return Number(info.lastInsertRowid);
}
export function setBuildStatus(id, status) {
    db.prepare(`UPDATE builds SET status = ? WHERE id = ?`).run(status, id);
}
export function finishBuild(id, o) {
    db.prepare(`
    UPDATE builds SET status = ?, error = ?, deployment_id = ?, finished_at = datetime('now') WHERE id = ?
  `).run(o.status, o.error ?? null, o.deploymentId ?? null, id);
}
export function getBuildsByProject(projectId, limit = 30) {
    return db.prepare(`SELECT * FROM builds WHERE project_id = ? ORDER BY id DESC LIMIT ?`)
        .all(projectId, limit);
}
// A worker that died mid-build leaves rows stuck in an in-progress state; close them out on startup
export function failInterruptedBuilds() {
    return db.prepare(`
    UPDATE builds
    SET status = 'failed', error = 'Worker restarted before this build finished', finished_at = datetime('now')
    WHERE status IN ('queued', 'cloning', 'building', 'starting')
  `).run().changes;
}
export function updateDeploymentContainer(id, containerId, hostPort) {
    db.prepare(`UPDATE deployments SET container_id = ?, host_port = ? WHERE id = ?`).run(containerId, hostPort, id);
}
export function getRestartCount(deploymentId) {
    const row = db.prepare(`
    SELECT COUNT(*) AS count FROM restart_attempts
    WHERE deployment_id = ? AND attempted_at > datetime('now', '-10 minutes')
  `).get(deploymentId);
    return row.count;
}
export function appendBuildLog(buildId, seq, text) {
    db.prepare(`INSERT INTO build_logs (build_id, seq, text) VALUES (?, ?, ?)`).run(buildId, seq, text);
}
export function getBuildLog(buildId) {
    const rows = db.prepare(`SELECT text FROM build_logs WHERE build_id = ? ORDER BY seq`)
        .all(buildId);
    return rows.map((r) => r.text).join("");
}
export function getBuild(id) {
    return db.prepare(`SELECT * FROM builds WHERE id = ?`).get(id);
}
export function getPreviewByName(name) {
    return db.prepare(`SELECT * FROM previews WHERE name = ?`).get(name);
}
export function getPreviewsByProject(projectId) {
    return db.prepare(`SELECT * FROM previews WHERE project_id = ? ORDER BY pr_number`)
        .all(projectId);
}
export function closePreview(id) {
    db.prepare(`UPDATE previews SET state = 'closed', closed_at = datetime('now') WHERE id = ?`).run(id);
}
export function markNamedDeploymentsStopped(repoName) {
    db.prepare(`UPDATE deployments SET status = 'stopped' WHERE repo_name = ? AND status = 'running'`).run(repoName);
}
export function getPreviewsWithStatus(projectId) {
    return db.prepare(`
    SELECT p.*,
      (SELECT d.status FROM deployments d WHERE d.repo_name = p.name ORDER BY d.id DESC LIMIT 1) AS deployment_status
    FROM previews p
    WHERE p.project_id = ?
    ORDER BY p.pr_number DESC
  `).all(projectId);
}
//addColumnIfMissing("projects", "app_port", "INTEGER NOT NULL DEFAULT 8080");
export function setProjectPort(id, port) {
    db.prepare(`UPDATE projects SET app_port = ? WHERE id = ?`).run(port, id);
}
// A deployment name is either a project slug or a preview name (<slug>-pr-N).
// Previews run on their project's settings.
export function getProjectByDeploymentName(name) {
    const bySlug = getProjectBySlug(name);
    if (bySlug)
        return bySlug;
    const preview = getPreviewByName(name);
    return preview ? getProject(preview.project_id) : undefined;
}
export function hasBuildInProgress() {
    const row = db.prepare(`SELECT COUNT(*) AS n FROM builds WHERE status IN ('queued','cloning','building','starting')`).get();
    return row.n > 0;
}
// A finished build that is not among the newest N of its project
const OLD_FINISHED_BUILD = `
  status IN ('live','failed')
  AND (SELECT COUNT(*) FROM builds n WHERE n.project_id = builds.project_id AND n.id > builds.id) >= ?
`;
export function countPrunableBuildLogs(keepPerProject) {
    const builds = db.prepare(`
    SELECT COUNT(*) AS n FROM builds
    WHERE ${OLD_FINISHED_BUILD}
      AND EXISTS (SELECT 1 FROM build_logs l WHERE l.build_id = builds.id)
  `).get(keepPerProject);
    const lines = db.prepare(`
    SELECT COUNT(*) AS n FROM build_logs
    WHERE build_id IN (SELECT id FROM builds WHERE ${OLD_FINISHED_BUILD})
  `).get(keepPerProject);
    return { builds: builds.n, lines: lines.n };
}
export function pruneBuildLogs(keepPerProject) {
    const run = db.transaction((keep) => {
        // mark first, while the log rows still exist to prove there was something to prune
        const marked = db.prepare(`
      UPDATE builds SET log_pruned = 1
      WHERE log_pruned = 0 AND ${OLD_FINISHED_BUILD}
        AND EXISTS (SELECT 1 FROM build_logs l WHERE l.build_id = builds.id)
    `).run(keep);
        const deleted = db.prepare(`
      DELETE FROM build_logs
      WHERE build_id IN (SELECT id FROM builds WHERE ${OLD_FINISHED_BUILD})
    `).run(keep);
        return { builds: marked.changes, lines: deleted.changes };
    });
    return run(keepPerProject);
}
export function resetDatabaseForTests() {
    // checks the connection itself, not an environment variable, so it can never wipe a file on disk
    if (!db.memory)
        throw new Error("refusing to reset a database that is not in-memory");
    db.pragma("foreign_keys = OFF");
    try {
        for (const table of [
            "build_logs", "builds", "env_vars", "previews", "restart_attempts",
            "deployments", "projects", "sessions", "users",
        ]) {
            db.prepare(`DELETE FROM ${table}`).run();
        }
        db.prepare(`DELETE FROM sqlite_sequence`).run();
    }
    finally {
        db.pragma("foreign_keys = ON");
    }
}
export function pingDatabase() {
    db.prepare("SELECT 1").get();
}
export function closeDatabase() {
    db.close();
}
//# sourceMappingURL=store.js.map