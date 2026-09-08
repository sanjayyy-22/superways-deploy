import Database from "better-sqlite3";
import path from "path";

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

export interface Deployment {
  id: number;
  repo_name: string;
  commit_sha: string;
  image_tag: string;
  container_id: string;
  container_name: string;
  host_port: number;
  status: string;
  created_at: string;
}

export function recordDeployment(data: {
  repoName: string;
  commitSha: string;
  imageTag: string;
  containerId: string;
  containerName: string;
  hostPort: number;
}): void {
  db.prepare(`
    INSERT INTO deployments (repo_name, commit_sha, image_tag, container_id, container_name, host_port, status)
    VALUES (@repoName, @commitSha, @imageTag, @containerId, @containerName, @hostPort, 'running')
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