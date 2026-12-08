import { describe, it, expect } from "vitest";
import express from "express";
import request from "supertest";
import { checkHealth, createHealthRouter, type HealthChecks } from "./health-core.js";

const up = () => Promise.resolve("ok");
const down = () => Promise.reject(new Error("down"));
const hangs = () => new Promise<never>(() => {});

const NAMES = ["database", "redis", "docker"] as const;
const checks = (overrides: Partial<HealthChecks> = {}): HealthChecks => ({
  database: up, redis: up, docker: up, ...overrides,
});
const appWith = (c: HealthChecks) => {
  const app = express();
  app.use(createHealthRouter(c));
  return app;
};

describe("/healthz", () => {
  it("reports healthy when everything is up", async () => {
    const res = await request(appWith(checks())).get("/healthz");
    expect(res.body).toEqual({ ok: true, database: true, redis: true, docker: true }); // body first, so a failure names the field
    expect(res.status).toBe(200);
  });

  it.each(NAMES)("returns 503 and flags only %s when it is down", async (name) => {
    const res = await request(appWith(checks({ [name]: down }))).get("/healthz");
    expect(res.status).toBe(503);
    expect(res.body[name]).toBe(false);
    for (const other of NAMES.filter((n) => n !== name)) expect(res.body[other], other).toBe(true);
  });

  it("exposes nothing but booleans", async () => {
    const res = await request(appWith(checks())).get("/healthz");
    expect(Object.values(res.body).every((v) => typeof v === "boolean")).toBe(true);
  });
});

describe("checkHealth", () => {
  it("treats a check that never answers as down, without waiting for it", async () => {
    const started = Date.now();
    const result = await checkHealth(checks({ redis: hangs }), 30);
    expect(result).toEqual({ ok: false, database: true, redis: false, docker: true });
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("treats a check that throws immediately as down", async () => {
    const result = await checkHealth(checks({ docker: () => { throw new Error("boom"); } }));
    expect(result.docker).toBe(false);
    expect(result.database).toBe(true);
  });
});