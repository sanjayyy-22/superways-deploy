import Database from "better-sqlite3";
import path from "path";
import crypto from "crypto";

const DB_PATH = path.join(process.cwd(), "krane.db");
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

function addColumnIfMissing(table: string, column: string, ddl: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
  }
}
addColumnIfMissing("users", "github_token_enc", "TEXT");

// never `SELECT users.*`: that would send the encrypted token to the browser
const USER_COLUMNS = `users.id, users.github_id, users.login, users.name, users.email,
  users.avatar_url, users.created_at, (users.github_token_enc IS NOT NULL) AS has_repo_access`;

export interface User {
  id: number;
  github_id: number;
  login: string;
  name: string | null;
  email: string | null;
  avatar_url: string | null;
  has_repo_access: number;
  created_at: string;
}

export function upsertUser(u: {
  githubId: number;
  login: string;
  name: string | null;
  email: string | null;
  avatarUrl: string | null;
  tokenEnc: string;
}): User {
  db.prepare(`
    INSERT INTO users (github_id, login, name, email, avatar_url, github_token_enc)
    VALUES (@githubId, @login, @name, @email, @avatarUrl, @tokenEnc)
    ON CONFLICT(github_id) DO UPDATE SET
      login = excluded.login, name = excluded.name, email = excluded.email,
      avatar_url = excluded.avatar_url, github_token_enc = excluded.github_token_enc
  `).run(u);
  return db.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE github_id = ?`).get(u.githubId) as User;
}

export function createSession(userId: number, ttlMs: number): string {
  const id = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();
  db.prepare(`INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)`).run(id, userId, expiresAt);
  return id;
} 

export function getUserBySession(sessionId: string): User | undefined {
  return db.prepare(`
    SELECT ${USER_COLUMNS} FROM sessions
    JOIN users ON users.id = sessions.user_id
    WHERE sessions.id = ? AND sessions.expires_at > ?
  `).get(sessionId, new Date().toISOString()) as User | undefined;
}

export function deleteSession(sessionId: string): void {
  db.prepare(`DELETE FROM sessions WHERE id = ?`).run(sessionId);
}


export interface Deployment {
  id: number;
  repo_name: string;
  commit_sha: string;
  image_tag: string;
  container_id: string;
  container_name: string;
  host_port: number;
  status: string;
  project_id: number | null;
  created_at: string;
}

export function recordDeployment(data: {
  repoName: string;
  commitSha: string;
  imageTag: string;
  containerId: string;
  containerName: string;
  hostPort: number;
  projectId: number;
}): void {
  db.prepare(`
    INSERT INTO deployments
      (repo_name, commit_sha, image_tag, container_id, container_name, host_port, status, project_id)
    VALUES
      (@repoName, @commitSha, @imageTag, @containerId, @containerName, @hostPort, 'running', @projectId)
  `).run(data);
}

export function markPreviousDeploymentsReplaced(repoName: string): void {
  db.prepare(`
    UPDATE deployments SET status = 'replaced'
    WHERE repo_name = ? AND status = 'running'
  `).run(repoName);
}

export function getLatestDeployment(repoName: string): Deployment | undefined {
  return db.prepare(`
    SELECT * FROM deployments
    WHERE repo_name = ? AND status = 'running'
    ORDER BY created_at DESC
    LIMIT 1
  `).get(repoName) as Deployment | undefined;
}

export function getAllDeployments(): Deployment[] {
  return db.prepare(`SELECT * FROM deployments ORDER BY created_at DESC`).all() as Deployment[];
}

export function markDeploymentFailed(deploymentId: number): void {
  db.prepare(`UPDATE deployments SET status = 'failed' WHERE id = ?`).run(deploymentId);
}

export function getRestartCount(deploymentId: number): number {
  const row = db.prepare(`
    SELECT COUNT(*) as count FROM restart_attempts WHERE deployment_id = ?
  `).get(deploymentId) as { count: number };
  return row.count;
}

export function recordRestartAttempt(deploymentId: number): void {
  db.prepare(`INSERT INTO restart_attempts (deployment_id) VALUES (?)`).run(deploymentId);
}

export function getUserTokenEnc(userId: number): string | null {
  const row = db
    .prepare(`SELECT github_token_enc FROM users WHERE id = ?`)
    .get(userId) as { github_token_enc: string | null } | undefined;
  return row?.github_token_enc ?? null;
}

export interface Project {
  id: number;
  user_id: number;
  github_repo_id: number;
  full_name: string;
  slug: string;
  clone_url: string;
  branch: string;
  webhook_id: number | null;
  created_at: string;
}

export function createProject(p: {
  userId: number;
  githubRepoId: number;
  fullName: string;
  slug: string;
  cloneUrl: string;
  branch: string;
  webhookId: number;
}): Project {
  const info = db.prepare(`
    INSERT INTO projects (user_id, github_repo_id, full_name, slug, clone_url, branch, webhook_id)
    VALUES (@userId, @githubRepoId, @fullName, @slug, @cloneUrl, @branch, @webhookId)
  `).run(p);
  return db.prepare(`SELECT * FROM projects WHERE id = ?`).get(Number(info.lastInsertRowid)) as Project;
}

export function getProjectByRepoId(githubRepoId: number): Project | undefined {
  return db.prepare(`SELECT * FROM projects WHERE github_repo_id = ?`).get(githubRepoId) as Project | undefined;
}

export function getProjectsByUser(userId: number): Project[] {
  return db.prepare(`SELECT * FROM projects WHERE user_id = ? ORDER BY created_at DESC`).all(userId) as Project[];
}

export function getProject(id: number): Project | undefined {
  return db.prepare(`SELECT * FROM projects WHERE id = ?`).get(id) as Project | undefined;
}

export function getDeploymentsByUser(userId: number): Deployment[] {
  return db.prepare(`
    SELECT d.* FROM deployments d
    JOIN projects p ON p.id = d.project_id
    WHERE p.user_id = ?
    ORDER BY d.id DESC
  `).all(userId) as Deployment[];
}

export function getDeployment(id: number): Deployment | undefined {
  return db.prepare(`SELECT * FROM deployments WHERE id = ?`).get(id) as Deployment | undefined;
}

export function deleteProject(id: number): void {
  db.prepare(`DELETE FROM env_vars WHERE project_id = ?`).run(id);
  db.prepare(`DELETE FROM projects WHERE id = ?`).run(id);
}

export function markProjectDeploymentsStopped(projectId: number): void {
  db.prepare(`UPDATE deployments SET status = 'stopped' WHERE project_id = ? AND status = 'running'`).run(projectId);
}

export function listEnvKeys(projectId: number): { key: string; updated_at: string }[] {
  return db.prepare(`SELECT key, updated_at FROM env_vars WHERE project_id = ? ORDER BY key`)
    .all(projectId) as { key: string; updated_at: string }[];
}

export function setEnvVar(projectId: number, key: string, valueEnc: string): void {
  db.prepare(`
    INSERT INTO env_vars (project_id, key, value_enc) VALUES (?, ?, ?)
    ON CONFLICT(project_id, key) DO UPDATE SET value_enc = excluded.value_enc, updated_at = datetime('now')
  `).run(projectId, key, valueEnc);
}

export function deleteEnvVar(projectId: number, key: string): boolean {
  return db.prepare(`DELETE FROM env_vars WHERE project_id = ? AND key = ?`).run(projectId, key).changes > 0;
}

export function getProjectBySlug(slug: string): Project | undefined {
  return db.prepare(`SELECT * FROM projects WHERE slug = ?`).get(slug) as Project | undefined;
}

export function getEnvVarsEnc(projectId: number): { key: string; value_enc: string }[] {
  return db.prepare(`SELECT key, value_enc FROM env_vars WHERE project_id = ? ORDER BY key`)
    .all(projectId) as { key: string; value_enc: string }[];
}