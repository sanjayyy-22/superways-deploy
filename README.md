![CI](https://github.com/sanjayyy-22/superways-deploy/actions/workflows/ci.yml/badge.svg)

# superways-deploy

A self-hosted deployment platform. Connect a GitHub repo, push code, and it builds a Docker
image, runs it as a container, routes traffic to it, and streams logs to a dashboard. A small
Railway/Render-style platform built from scratch in TypeScript.

<!-- screenshot: dashboard with deployments and live logs -->

## Features

- GitHub OAuth login; add repositories from the dashboard (the server creates the push webhook)
- Push-to-deploy with HMAC-verified webhooks, plus a manual **Deploy now**
- Runtime detection (Dockerfile, Node, Go, Python) and image builds through the Docker Engine API
- Build stages (queued, cloning, building, starting, live) with saved build logs
- Live container log streaming over Server-Sent Events
- One-click rollback to any previous deployment, reusing its existing image
- Per-project environment variables, encrypted at rest and write-only in the UI
- Subdomain routing: `<owner>-<repo>.localhost` forwards to the right container
- Health checks with automatic restart and crash-loop protection
- Per-user isolation of projects, deployments, builds, and logs

## Architecture

```mermaid
flowchart LR
  GH[GitHub] -- push webhook --> API[API server :8080]
  Browser --> FE[Frontend :5173]
  FE -- /api /auth /logs --> API
  API -- jobs --> Redis[(Redis queue)]
  Redis --> Worker
  Worker -- clone, build, run --> Docker[Docker Engine]
  API --> DB[(SQLite)]
  Worker --> DB
  Proxy[Reverse proxy :9000] -- lookup --> DB
  Proxy --> App[App containers]
  Docker --- App
```

| Process | Start command | Role |
|---|---|---|
| API server | `npm run dev:server` (in `backend/`) | OAuth, webhooks, REST API, log streaming, health checker |
| Worker | `npm run dev:worker` | Build and rollback jobs, one lock per repo |
| Reverse proxy | `npm run dev:proxy` | Routes `<slug>.localhost` to the running container |
| Frontend | `npm run dev` (in `frontend/`) | React + Vite dashboard |
| Redis | started by the devcontainer | Job queue |

**Stack:** TypeScript, Express, BullMQ + Redis, SQLite (better-sqlite3), dockerode, http-proxy,
React + Vite.

## How a deploy works

1. GitHub sends a push event. The server verifies the HMAC signature, finds the project by
   repository id, and checks the branch.
2. A job goes on the queue and the request returns immediately.
3. The worker takes a per-repo lock, clones with the project owner's token, detects the runtime,
   builds the image, and replaces the running container.
4. The deployment is recorded in SQLite. The proxy looks up the current deployment on every
   request, so routing changes need no reload.

## Getting started

1. Open the repo in GitHub Codespaces. The devcontainer installs dependencies, enables
   Docker-in-Docker, and starts Redis.
2. Create a GitHub OAuth App. Set the callback URL to `<APP_URL>/auth/github/callback`.
3. Copy `backend/.env.example` to `backend/.env` and fill it in.
4. In the Ports tab, make port 8080 public so GitHub can deliver webhooks.
5. Start the four processes from the table above, each in its own terminal.
6. Log in, open **Add repository**, pick a repo, and push a commit.

## Design decisions

- **Webhook handling:** the raw request body is used for the HMAC check, verified in constant
  time, then the job is queued and the request answered immediately.
- **Concurrency:** different repos build in parallel, builds of the same repo run one at a time.
- **Rollback:** reuses the image already built for that commit instead of rebuilding, and runs
  through the same queue and lock as deploys.
- **Secrets:** GitHub tokens and environment variables are encrypted with AES-256-GCM, never
  returned by the API, and scrubbed from clone errors and logs.
- **Replacing deployments:** containers have deterministic names, so a new deploy finds and
  replaces the old one without extra state. SQLite keeps the history.
- **Ownership checks** return 404 rather than 403, so they don't reveal that another user's
  resources exist.

## Known limitations

- The per-repo lock is in-memory, so it only works with a single worker process. Scaling out
  would need a Redis-based lock.
- Containers have no CPU or memory limits yet.
- The health checker runs inside the API process and can race with a deploy.
- Subdomain routing is verified locally. Wildcard DNS and TLS for a public domain aren't set up.
- It builds and runs users' code on the host, so sign-in is restricted by an allowlist.
- Old images and build logs are not pruned.