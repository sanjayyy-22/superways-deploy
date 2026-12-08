import express, { type Express, type Request, type Response, type NextFunction } from "express";
import fs from "fs";
import path from "path";

// paths that belong to the backend and must never be answered with the dashboard
const BACKEND_PREFIXES = /^\/(api|auth|logs|webhook|healthz)(\/|$)/;

export function dashboardDir(): string {
  return path.resolve(process.env.FRONTEND_DIST ?? path.join(process.cwd(), "../frontend/dist"));
}

export function securityHeaders(_req: Request, res: Response, next: NextFunction) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "same-origin");
  next();
}

// Serves the built dashboard, falling back to index.html for client-side routes such as
// /projects/3/settings. Returns false and serves nothing when there is no build (development
// uses the Vite server instead). The fallback is a middleware, not a wildcard route, so it
// behaves the same on Express 4 and 5.
export function mountDashboard(app: Express, dir = dashboardDir()): boolean {
  if (!fs.existsSync(path.join(dir, "index.html"))) return false;

  app.use(
    express.static(dir, {
      index: false,
      setHeaders(res, filePath) {
        // Vite fingerprints everything under /assets, so those files can be cached forever
        const hashed = path.relative(dir, filePath).split(path.sep)[0] === "assets";
        res.setHeader("Cache-Control", hashed ? "public, max-age=31536000, immutable" : "public, max-age=3600");
      },
    })
  );

  app.use((req, res, next) => {
    if ((req.method !== "GET" && req.method !== "HEAD") || BACKEND_PREFIXES.test(req.path)) return next();
    res.setHeader("Cache-Control", "no-cache"); // always fetch the newest index.html
    res.sendFile("index.html", { root: dir }); // with a root, dot-folders in the install path can't block it
  });
  return true;
}

// An unknown /api path answers with JSON, not a "Cannot GET" HTML page.
export function apiNotFound(req: Request, res: Response, next: NextFunction) {
  if (!BACKEND_PREFIXES.test(req.path)) return next();
  res.status(404).json({ error: "Not found" });
}