import { describe, it, expect, afterEach, vi } from "vitest";
import { appUrl, baseDomain, databasePath, dataDir, workspaceRoot } from "./config.js";
import path from "path";

const KEYS = ["BASE_DOMAIN", "PUBLIC_SCHEME", "PUBLIC_PROXY_PORT", "PROXY_PORT"];

// every test sets all four, so none depends on the machine's environment
function setEnv(values: Record<string, string | undefined> = {}) {
  for (const key of KEYS) vi.stubEnv(key, values[key]);
}
afterEach(() => vi.unstubAllEnvs());

describe("appUrl", () => {
  it("defaults to local development: http, localhost, proxy port 9000", () => {
    setEnv();
    expect(appUrl("my-app")).toBe("http://my-app.localhost:9000");
  });

  it("follows PROXY_PORT locally", () => {
    setEnv({ PROXY_PORT: "9100" });
    expect(appUrl("my-app")).toBe("http://my-app.localhost:9100");
  });

  it("builds a production address with no port", () => {
    setEnv({ BASE_DOMAIN: "example.com", PUBLIC_SCHEME: "https" });
    expect(appUrl("my-app")).toBe("https://my-app.example.com");
  });

  it("honours an explicit port, and an explicitly empty one", () => {
    setEnv({ BASE_DOMAIN: "example.com", PUBLIC_SCHEME: "https", PUBLIC_PROXY_PORT: "8443" });
    expect(appUrl("a")).toBe("https://a.example.com:8443");
    setEnv({ PUBLIC_PROXY_PORT: "" });
    expect(appUrl("a")).toBe("http://a.localhost");
  });

  it("normalises the base domain", () => {
    setEnv({ BASE_DOMAIN: " .Example.COM. " });
    expect(baseDomain()).toBe("example.com");
  });

  it("falls back to http for an unrecognised scheme", () => {
    setEnv({ BASE_DOMAIN: "example.com", PUBLIC_SCHEME: "ftp" });
    expect(appUrl("a")).toMatch(/^http:\/\//);
  });
});

function setLocations(values: Record<string, string | undefined> = {}) {
  for (const key of ["DATA_DIR", "KRANE_DB_PATH"]) vi.stubEnv(key, values[key]);
}

describe("data locations", () => {
  it("defaults to the current directory", () => {
    setLocations();
    expect(dataDir()).toBe(process.cwd());
    expect(databasePath()).toBe(path.join(process.cwd(), "krane.db"));
    expect(workspaceRoot()).toBe(path.join(process.cwd(), "workspace"));
  });

  it("keeps the database and clones under DATA_DIR", () => {
    setLocations({ DATA_DIR: "/srv/krane" });
    const root = path.resolve("/srv/krane");
    expect(databasePath()).toBe(path.join(root, "krane.db"));
    expect(workspaceRoot()).toBe(path.join(root, "workspace"));
  });

  it("ignores a blank DATA_DIR", () => {
    setLocations({ DATA_DIR: "   " });
    expect(dataDir()).toBe(process.cwd());
  });

  it("lets KRANE_DB_PATH override only the database file", () => {
    setLocations({ DATA_DIR: "/srv/krane", KRANE_DB_PATH: ":memory:" });
    expect(databasePath()).toBe(":memory:");
    expect(workspaceRoot()).toBe(path.join(path.resolve("/srv/krane"), "workspace"));
  });
});