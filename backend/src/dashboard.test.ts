import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import request from "supertest";
import fs from "fs";
import os from "os";
import path from "path";
import { mountDashboard, apiNotFound, securityHeaders } from "./dashboard.js";

let dir: string;
let app: express.Express;

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "dashboard-"));
  fs.mkdirSync(path.join(dir, "assets"));
  fs.writeFileSync(path.join(dir, "index.html"), "<html>dashboard</html>");
  fs.writeFileSync(path.join(dir, "favicon.svg"), "<svg/>");
  fs.writeFileSync(path.join(dir, "assets", "app-abc123.js"), "console.log(1)");

  app = express();
  app.use(securityHeaders);
  app.get("/auth/github", (_req, res) => res.send("oauth"));
  mountDashboard(app, dir);
  app.use(apiNotFound);
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("dashboard", () => {
  it("serves index.html at the root and never caches it", async () => {
    const res = await request(app).get("/");
    expect(res.status).toBe(200);
    expect(res.text).toContain("dashboard");
    expect(res.headers["cache-control"]).toBe("no-cache");
  });

  it("falls back to index.html for client-side routes", async () => {
    const res = await request(app).get("/projects/5/settings");
    expect(res.status).toBe(200);
    expect(res.text).toContain("dashboard");
  });

  it("caches fingerprinted assets forever and other files briefly", async () => {
    expect((await request(app).get("/assets/app-abc123.js")).headers["cache-control"]).toMatch(/immutable/);
    const icon = await request(app).get("/favicon.svg");
    expect(icon.headers["cache-control"]).toBe("public, max-age=3600");
  });

  it("does not hijack backend routes", async () => {
    expect((await request(app).get("/auth/github")).text).toBe("oauth");
  });

  it("answers unknown backend paths with JSON, never the dashboard", async () => {
    for (const url of ["/api/nope", "/auth/nope", "/logs", "/webhook"]) {
      const res = await request(app).get(url);
      expect(res.status, url).toBe(404);
      expect(res.body, url).toEqual({ error: "Not found" });
    }
  });

  it("only answers GET and HEAD with the dashboard", async () => {
    expect((await request(app).post("/projects")).status).toBe(404);
    expect((await request(app).head("/projects")).status).toBe(200);
  });

  it("sets security headers", async () => {
    const res = await request(app).get("/");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("serves nothing when there is no build", () => {
    expect(mountDashboard(express(), path.join(dir, "missing"))).toBe(false);
  });
});