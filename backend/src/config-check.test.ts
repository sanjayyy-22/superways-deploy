import { describe, it, expect } from "vitest";
import { findConfigProblems } from "./config-check.js";

const GOOD: NodeJS.ProcessEnv = {
  GITHUB_OAUTH_CLIENT_ID: "id",
  GITHUB_OAUTH_CLIENT_SECRET: "secret",
  APP_URL: "https://deploy.example.com",
  WEBHOOK_BASE_URL: "https://deploy.example.com",
  WEBHOOK_SECRET: "a".repeat(32),
  TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
  ALLOWED_GITHUB_LOGINS: "alice",
  COOKIE_SECURE: "true",
};
const change = (values: Record<string, string | undefined>): NodeJS.ProcessEnv => ({ ...GOOD, ...values });

describe("findConfigProblems: server", () => {
  it("accepts a complete configuration", () => {
    expect(findConfigProblems(GOOD, "server")).toEqual({ errors: [], warnings: [] });
  });

  it.each([
    "GITHUB_OAUTH_CLIENT_ID", "GITHUB_OAUTH_CLIENT_SECRET", "APP_URL", "WEBHOOK_BASE_URL",
    "WEBHOOK_SECRET", "TOKEN_ENCRYPTION_KEY", "ALLOWED_GITHUB_LOGINS",
  ])("reports a missing %s", (name) => {
    const { errors } = findConfigProblems(change({ [name]: undefined }), "server");
    expect(errors.some((e) => e.includes(name))).toBe(true);
  });

  it("reports every problem at once, not only the first", () => {
    expect(findConfigProblems({}, "server").errors.length).toBeGreaterThanOrEqual(7);
  });

  it.each([
    ["a trailing slash", "https://deploy.example.com/"],
    ["a path", "https://deploy.example.com/app"],
    ["no scheme", "deploy.example.com"],
    ["a non-http scheme", "ftp://deploy.example.com"],
  ])("rejects an APP_URL with %s", (_label, value) => {
    const { errors } = findConfigProblems(change({ APP_URL: value }), "server");
    expect(errors.some((e) => e.includes("APP_URL"))).toBe(true);
  });

  it("accepts a local http APP_URL with a port", () => {
    const report = findConfigProblems(change({ APP_URL: "http://localhost:5173", COOKIE_SECURE: undefined }), "server");
    expect(report).toEqual({ errors: [], warnings: [] });
  });

  it("rejects an encryption key of the wrong length", () => {
    const key = Buffer.alloc(8).toString("base64");
    expect(findConfigProblems(change({ TOKEN_ENCRYPTION_KEY: key }), "server").errors.join()).toMatch(/32 bytes/);
  });

  it("warns, but does not fail, on a short webhook secret", () => {
    const report = findConfigProblems(change({ WEBHOOK_SECRET: "short" }), "server");
    expect(report.errors).toEqual([]);
    expect(report.warnings.join()).toMatch(/WEBHOOK_SECRET/);
  });

  it("warns when an https site does not mark cookies Secure", () => {
    const report = findConfigProblems(change({ COOKIE_SECURE: undefined }), "server");
    expect(report.errors).toEqual([]);
    expect(report.warnings.join()).toMatch(/COOKIE_SECURE/);
  });
});

describe("findConfigProblems: other settings and roles", () => {
  it("rejects a BASE_DOMAIN that includes a scheme", () => {
    expect(findConfigProblems(change({ BASE_DOMAIN: "https://example.com" }), "server").errors.join()).toMatch(/BASE_DOMAIN/);
    expect(findConfigProblems({ BASE_DOMAIN: "https://example.com" }, "proxy").errors.join()).toMatch(/BASE_DOMAIN/);
  });

  it("warns about limits that are not positive numbers", () => {
    const report = findConfigProblems(change({ CONTAINER_MEMORY_MB: "lots", CONTAINER_CPUS: "0" }), "server");
    expect(report.warnings.join()).toMatch(/CONTAINER_MEMORY_MB/);
    expect(report.warnings.join()).toMatch(/CONTAINER_CPUS/);
  });

  it("the worker only needs the encryption key", () => {
    expect(findConfigProblems({}, "worker").errors).toHaveLength(1);
    expect(findConfigProblems({ TOKEN_ENCRYPTION_KEY: GOOD.TOKEN_ENCRYPTION_KEY }, "worker").errors).toEqual([]);
  });

  it("the proxy needs nothing", () => {
    expect(findConfigProblems({}, "proxy")).toEqual({ errors: [], warnings: [] });
  });
});