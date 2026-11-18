import { describe, it, expect } from "vitest";
import { slugify } from "./slug.js";

describe("slugify", () => {
  it("lowercases and joins owner and repo with a hyphen", () => {
    expect(slugify("Sanjayyy-22/Test-Repo")).toBe("sanjayyy-3232-test-repo");
  });

  it("replaces dots and underscores", () => {
    expect(slugify("owner/my_repo.v2")).toBe("owner-my-repo-v2");
  });

  it("collapses runs of separators and trims the ends", () => {
    expect(slugify("--owner//repo..")).toBe("owner-repo");
  });

  it("caps the length at 50", () => {
    expect(slugify("owner/" + "a".repeat(100)).length).toBeLessThanOrEqual(50);
  });

  it("never ends with a hyphen after truncating", () => {
    const slug = slugify("o/" + "a".repeat(47) + "-b"); // the 50th character lands on a separator
    expect(slug.length).toBeLessThanOrEqual(50);
    expect(slug.endsWith("-")).toBe(false);
  });

  it("always produces a valid DNS label", () => {
    for (const name of ["a/b", "Foo/Bar_Baz.js", "x/" + "y-".repeat(40)]) {
      expect(slugify(name)).toMatch(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/);
    }
  });
});