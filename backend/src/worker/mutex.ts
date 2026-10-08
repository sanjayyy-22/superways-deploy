const queues = new Map<string, Promise<unknown>>();

export function runExclusive<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = queues.get(key) ?? Promise.resolve();

  // Chain this task after whatever's currently running for this key.
  // .catch(() => {}) here just prevents one failed job from permanently
  // blocking future jobs for the same repo — we still propagate the real
  // error below via `run`, this is only for the internal chaining.
  const run = previous.then(task, task);
  queues.set(key, run.catch(() => {}));

  return run;
}