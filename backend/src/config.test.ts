import { describe, it, expect, afterEach, vi } from "vitest";
import { appUrl, baseDomain } from "./config.js";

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