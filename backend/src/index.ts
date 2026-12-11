import "dotenv/config";
import "./guard-server.js";

import { healthRouter } from "./health/healthz.js";
import { mountDashboard, dashboardDir, apiNotFound, securityHeaders } from "./dashboard.js";
import { handlePullRequestEvent } from "./api/pull-request.js";
import express from "express";
import { Webhooks } from "@octokit/webhooks";
import cookieParser from "cookie-parser";
import { buildQueue } from "./worker/queue.js";
import { streamLogsHandler } from "./api/log.js";
import { getAllDeployments, getDeploymentsByUser, getProjectByRepoId, Project } from "./store/store.js";
import { startHealthChecker } from "./health/health.js";
import cors from "cors";
import { authRouter, requireAuth } from "./api/auth.js";
import { reposRouter } from "./api/repos.js";
import { projectsRouter } from "./api/projects.js";
import { deployActionsRouter } from "./api/deploy-action.js";
import { projectEnvRouter } from "./api/project-env.js";
import { buildsRouter } from "./api/builds.js";
import { reconcileDeployments } from "./health/reconcile.js";
import { startOrphanSweeper } from "./scripts/orphans.js";
import { startRetentionSweeper } from "./retention/sweeper.js";

const app = express();
app.use(cookieParser());
app.use(securityHeaders);
app.use(healthRouter);

app.use(authRouter);
app.use(reposRouter);
app.use(projectsRouter);
app.use(deployActionsRouter);
app.use(projectEnvRouter);
app.use(buildsRouter);


const port = process.env.PORT || 8080;
const TARGET_BRANCH = process.env.TARGET_BRANCH || "main";


// Express needs the raw body to verify GitHub signatures properly
app.use(express.raw({ type: "application/json" }));
app.use(cors());

const webhooks = new Webhooks({
  secret: process.env.WEBHOOK_SECRET as string,
});

reconcileDeployments()
  .catch((err) => console.error("[reconcile] failed:", err.message))
  .finally(() => {
    startHealthChecker();
    startOrphanSweeper();
    startRetentionSweeper();
  });
app.post("/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  const signature = req.headers["x-hub-signature-256"] as string | undefined;
  if (!signature || !Buffer.isBuffer(req.body)) {
    res.status(415).send("Webhook must be sent as application/json with a signature");
    return;
  }
  const body = req.body.toString();

  if (!(await webhooks.verify(body, signature))) {
    res.status(401).send("Unauthorized");
    return;
  }

  const event = req.headers["x-github-event"];
  if (event !== "push" && event !== "pull_request") {
    res.status(200).send("Event type not handled");
    return;
  }

  const payload = JSON.parse(body);

  const project = getProjectByRepoId(payload.repository.id);
  if (!project) {
    res.status(200).send("Repository not registered");
    return;
  }

  if (!project) {
    res.status(200).send("Repository not registered");
    return;
  }

  if (event === "pull_request") {
    res.status(200).send(await handlePullRequestEvent(project, payload));
    return;
  }
  if (payload.deleted) {
    res.status(200).send("Branch deletion ignored");
    return;
  }

  const branch = String(payload.ref).replace("refs/heads/", "");
  if (branch !== project.branch) {
    res.status(200).send("Branch not handled");
    return;
  }

  const commitSha = payload.after;
  await buildQueue.add("build", {
    projectId: project.id,
    repoUrl: project.clone_url,
    branch,
    commitSha,
    repoName: project.slug,
  });

  console.log(`Push verified: ${project.full_name}@${commitSha} on ${branch}`);
  res.status(200).send("OK");
});

app.get("/api/deployments", requireAuth, (req, res) => {
  res.json(getDeploymentsByUser(req.user!.id));
});

app.get("/logs", requireAuth, streamLogsHandler);


if (mountDashboard(app)) console.log(`[dashboard] serving ${dashboardDir()}`);
else console.log("[dashboard] no build found (development uses the Vite server)");
app.use(apiNotFound);

const onListening = () => console.log(`Server listening on port ${port}`);
const listenHost = process.env.LISTEN_HOST?.trim();

const httpServer = listenHost
  ? app.listen(Number(port), listenHost, onListening)
  : app.listen(port, onListening);