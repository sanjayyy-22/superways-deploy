import { describe, it, expect } from "vitest";
import { generateDockerFile } from "./dockerfile-templates.js";

const RUNTIMES = ["node", "go", "python"] as const;

// The templates are indented inside the source file and Docker ignores that,
// so compare trimmed lines rather than raw text.
function instructions(text: string): string[] {
  return text.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
}

describe("generateDockerFile", () => {
  it.each(RUNTIMES)("%s template begins with FROM and ends with CMD", (runtime) => {
    const lines = instructions(generateDockerFile(runtime));
    expect(lines[0]).toMatch(/^FROM /);
    expect(lines[lines.length - 1]).toMatch(/^CMD /);
  });

  it.each(RUNTIMES)("%s template copies into a directory, never onto a file", (runtime) => {
    const copies = instructions(generateDockerFile(runtime)).filter((l) => l.startsWith("COPY "));
    expect(copies.length).toBeGreaterThan(0);
    for (const line of copies) {
      const args = line.split(/\s+/).slice(1).filter((a) => !a.startsWith("--"));
      const destination = args[args.length - 1];
      expect(destination === "." || destination === "./" || destination.endsWith("/"), `"${line}"`).toBe(true);
    }
  });

  it("refuses to generate a Dockerfile when the repo has its own", () => {
    expect(() => generateDockerFile("dockerfile")).toThrow();
  });
});