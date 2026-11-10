import Docker from "dockerode";
import { getAllDeployments } from "../store/store.js";

const docker = new Docker();

export interface Orphan {
  id: string;
  name: string;
  state: string;
  ageMinutes: number;
}

// A managed container is an orphan when no running deployment points at it. The grace period
// matters: a new container exists for a moment before its deployment row is written.
export async function findOrphans(graceMinutes: number): Promise<Orphan[]> {
  const containers = await docker.listContainers({
    all: true,
    filters: { label: ["krane.managed=true"] }, // only containers this platform created: never redis, never yours
  });
  const liveIds = new Set(
    getAllDeployments().filter((d) => d.status === "running").map((d) => d.container_id)
  );
  const nowSeconds = Date.now() / 1000;

  return containers
    .filter((c) => !liveIds.has(c.Id))
    .map((c) => ({
      id: c.Id,
      name: (c.Names[0] ?? "").replace(/^\//, ""),
      state: c.State,
      ageMinutes: Math.floor((nowSeconds - c.Created) / 60),
    }))
    .filter((o) => o.ageMinutes >= graceMinutes);
}

export async function removeOrphan(id: string): Promise<void> {
  await docker.getContainer(id).remove({ force: true });
}