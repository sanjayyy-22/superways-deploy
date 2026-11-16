import { describe, it, expect } from "vitest";
import { runExclusive } from "./mutex.js";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("runExclusive", () => {
  const task = (events: string[], name: string, ms: number) => async () => {
    events.push(`start ${name}`);
    await sleep(ms);
    events.push(`end ${name}`);
  };

  it("runs tasks with the same key one at a time, in order", async () => {
    const events: string[] = [];
    await Promise.all([
      runExclusive("repo", task(events, "a", 30)),
      runExclusive("repo", task(events, "b", 1)),
    ]);
    expect(events).toEqual(["start a", "end a", "start b", "end b"]);
  });

  it("runs tasks with different keys in parallel", async () => {
    const events: string[] = [];
    await Promise.all([
      runExclusive("one", task(events, "a", 30)),
      runExclusive("two", task(events, "b", 1)),
    ]);
    expect(events.indexOf("start b")).toBeLessThan(events.indexOf("end a"));
  });

  it("never lets two tasks with the same key overlap under load", async () => {
    let active = 0;
    let peak = 0;
    await Promise.all(
      Array.from({ length: 20 }, () =>
        runExclusive("busy", async () => {
          active++;
          peak = Math.max(peak, active);
          await sleep(1);
          active--;
        })
      )
    );
    expect(peak).toBe(1);
  });

  it("returns the task's value", async () => {
    await expect(runExclusive("value", async () => 42)).resolves.toBe(42);
  });

  it("passes errors to the caller without blocking the next task", async () => {
    await expect(
      runExclusive("fails", async () => {
        throw new Error("boom");
      })
    ).rejects.toThrow("boom");
    await expect(runExclusive("fails", async () => "still works")).resolves.toBe("still works");
  });
});