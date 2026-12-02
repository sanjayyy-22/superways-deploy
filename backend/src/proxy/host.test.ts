import { describe, it, expect } from "vitest";
import { appNameFromHost } from "./host.js";

describe("appNameFromHost", () => {
  it("returns the app name for <app>.<base>", () => {
    expect(appNameFromHost("my-app.localhost", "localhost")).toBe("my-app");
    expect(appNameFromHost("my-app.example.com", "example.com")).toBe("my-app");
  });

  it("ignores the port and letter case", () => {
    expect(appNameFromHost("My-App.localhost:9000", "localhost")).toBe("my-app");
  });

  it("rejects hosts outside the base domain", () => {
    for (const host of ["my-app.localhost.evil.com", "my-app.example.org", "localhost", "localhost:9000", "evil.com"]) {
      expect(appNameFromHost(host, "localhost"), host).toBeNull();
    }
  });

  it("rejects the bare base domain and nested subdomains", () => {
    expect(appNameFromHost("example.com", "example.com")).toBeNull();
    expect(appNameFromHost("a.b.example.com", "example.com")).toBeNull();
  });

  it("rejects malformed names", () => {
    for (const host of ["-app.localhost", "app-.localhost", "ap p.localhost", "app_x.localhost", ".localhost"]) {
      expect(appNameFromHost(host, "localhost"), host).toBeNull();
    }
  });

  it("handles a missing Host header", () => {
    expect(appNameFromHost(undefined, "localhost")).toBeNull();
  });
});