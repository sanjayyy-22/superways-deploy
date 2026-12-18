# superways-deploy

![CI](https://github.com/sanjayyy-22/superways-deploy/actions/workflows/ci.yml/badge.svg)

A small self-hosted deployment platform, in the spirit of Railway or Render, built from scratch in TypeScript.
Connect a GitHub repository, push code, and the platform builds a Docker image, runs it as a container,
gives it a subdomain, and shows its builds and logs in a dashboard.

<!-- Live demo: https://deploy.superways.duckdns.org  (add after deployment) -->
<!-- Demo video: (add link) -->

<!-- screenshot: docs/images/dashboard.png -->

## What it does

**Deploying**
- Push-to-deploy through HMAC-verified GitHub webhooks, plus a manual **Deploy now**
- Detects the runtime (your own `Dockerfile`, Node, Go, or Python) and builds with the Docker Engine API
- **Rollback** to any earlier deployment, reusing its existing image (no rebuild)
- **Pull request previews**: each open PR gets its own temporary app, removed when the PR closes
- Per-project app port and encrypted environment variables

**Seeing what's happening**
- Build stages (queued, cloning, building, starting, live, failed) with saved build logs
- Live container logs streamed to the browser over Server-Sent Events
- Health checks that restart crashed containers, and startup reconciliation that repairs drift

**Safety and housekeeping**
- GitHub login with a sign-in allowlist, and per-user isolation of every project, build, and log
- Memory, CPU, and process limits on every container
- Retention: build clones, queue history, build logs, and old images are cleaned up on a schedule
- Graceful shutdown, a `/healthz` endpoint, and startup config validation

## Architecture

```mermaid
flowchart LR
  GH[GitHub] -- push / PR webhook --> API[API server :8080]
  Browser --> API
  API -- jobs --> Redis[(Redis queue)]
  Redis --> Worker
  Worker -- clone, build, run --> Docker[Docker Engine]
  API --> DB[(SQLite)]
  Worker --> DB
  Browser -- app.domain --> Proxy[App proxy :9000]
  Proxy -- looks up port --> DB
  Proxy --> App[App containers]
  Docker --- App
```

| Process | Role |
|---|---|
| **API server** | Login, webhooks, REST API, log streaming, serves the dashboard, health checker, startup reconciliation |
| **Worker** | Build and rollback jobs, with one lock per repository |
| **App proxy** | Reads the subdomain and forwards to that app's container |
| **Redis** | Job queue between the API and the worker |
| **SQLite** | Users, projects, deployments, builds, environment variables |

### How a deploy works

1. GitHub sends a push event. The API verifies the signature, finds the project by repository id, and checks the branch.
2. The API queues a job and answers immediately, so GitHub never waits on a build.
3. The worker takes the per-repo lock, clones with the project owner's token, detects the runtime, and builds the image.
4. It starts the new container, removes the old one, and records the deployment.
5. The proxy looks up the current deployment on every request, so a new version is live with no reload.

## Design decisions

- **Queue, don't build inline.** The webhook only enqueues. Different repos build in parallel; builds of one repo run one at a time.
- **Rollback reuses the image,** and runs through the same queue and lock, so it can't race a build.
- **Two sources of truth** (SQLite says what should run, Docker says what is running) drift apart in real life.
  Startup reconciliation, the health checker, and the orphan sweeper each repair one kind of drift.
- **Deterministic container names** let a new deploy find and replace the old one without extra state.
- **Previews are just deployments under another name,** so the queue, lock, proxy, health checks, and cleanup all work unchanged.
  Forks never get previews, previews get no production environment variables, and each project is capped at five.
- **Secrets:** GitHub tokens and environment variables are encrypted with AES-256-GCM, never returned by the API,
  and scrubbed from clone errors and build logs.
- **Ownership checks return 404,** not 403, so another user's resources can't even be discovered.
- **Tested against its failure modes:** in-memory SQLite, a fake Docker for reconciliation, and a route-level
  access-control table that checks every project route for anonymous, other-user, and owner access.

## Tech stack

TypeScript, Node 20, Express, BullMQ + Redis, SQLite (better-sqlite3), dockerode, http-proxy,
React + Vite, Vitest + supertest, GitHub Actions, Docker Compose.

## Running it

Requires Docker with Compose, and a GitHub OAuth App.

```bash
git clone https://github.com/sanjayyy-22/superways-deploy
cd superways-deploy
cp .env.example .env
```

Edit `.env` (the file documents each value) and generate fresh secrets:

```bash
openssl rand -hex 32      # WEBHOOK_SECRET
openssl rand -base64 32   # TOKEN_ENCRYPTION_KEY
sed -i "s/^DOCKER_GID=.*/DOCKER_GID=$(stat -c %g /var/run/docker.sock)/" .env
```

Start everything:

```bash
docker compose up -d --build
docker compose ps
```

| Setting | Local | Public server |
|---|---|---|
| `BASE_DOMAIN` | `localhost` | your domain |
| `PUBLIC_SCHEME` | `http` | `https` |
| `APP_URL` | `http://localhost:8080` | `https://deploy.<your domain>` |
| `COOKIE_SECURE` | `false` | `true` |

GitHub must be able to reach `WEBHOOK_BASE_URL`, so locally you need a public tunnel (or a Codespace's public port).
The OAuth App's callback URL is `<APP_URL>/auth/github/callback`.

## Development

```bash
cd backend && npm install && npm run dev:server   # API
npm run dev:worker                                # worker, in another terminal
npm run dev:proxy                                 # app proxy, in another terminal
cd ../frontend && npm install && npm run dev      # dashboard
```

```bash
cd backend && npm test && npm run typecheck       # 150+ tests, run on every push in CI
```

## Project structure

```
backend/src/
  api/         auth, projects, deploy actions, builds, environment variables, PR events
  worker/      queue, build worker, rollback, preview teardown, per-repo lock
  builder/     Dockerfile templates and image builds
  deploy/      container runner (limits, ports, environment)
  detector/    runtime detection
  proxy/       subdomain reverse proxy
  health/      health checker, startup reconciliation, orphan sweeper, /healthz
  retention/   cleanup sweeper and image pruning
  store/       SQLite schema and queries
frontend/src/  React dashboard
```

## Known limitations

- The per-repo lock lives in memory, so it supports a single worker process. Scaling out needs a Redis-based lock.
- Builds run arbitrary Dockerfile commands on the host and are not resource-limited, which is why sign-in is allowlisted.
- The health checker runs inside the API process and can briefly race with a deploy.
- Image pruning only reports by default, and dangling images are not cleaned up automatically.

## Roadmap

Public deployment behind Caddy with wildcard HTTPS, preview links posted as pull request comments,
custom app names, and per-container metrics.
