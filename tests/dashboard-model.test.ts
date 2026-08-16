import { describe, expect, it } from "vitest";
import type { Domain, Worker, WorkerStatus } from "@1122/worker-protocol";
import { buildDashboardModel } from "../apps/web/src/dashboard-model.js";

const now = new Date("2026-08-16T10:00:00.000Z");

function worker(
  name: string,
  status: WorkerStatus,
  options: Partial<Worker> = {},
): Worker {
  return {
    id: name.toLowerCase(),
    slug: name.toLowerCase(),
    name,
    role: "Specialist",
    domainId: "marketing",
    runtimeProfileId: "codex-default",
    status,
    createdAt: now,
    updatedAt: now,
    ...options,
  };
}

const marketing: Domain = {
  id: "marketing",
  slug: "digital-marketing",
  name: "Digital Marketing",
  description: "Marketing operations",
  objectives: [],
  constraints: [],
  policies: [],
  responsibilities: [],
  targets: [],
  defaultSkillIds: [],
  defaultToolIds: [],
  version: 1,
  createdAt: now,
  updatedAt: now,
};

describe("workforce dashboard model", () => {
  it("summarizes live worker, task, and configured workstation state", () => {
    const workers = [
      worker("Zara", "error", { domainId: "missing" }),
      worker("Mounir", "working", { workstationProfileId: "linux-media" }),
      worker("Amal", "ready"),
      worker("Badr", "waiting"),
      worker("Cora", "meeting"),
      worker("Dina", "paused"),
      worker("Evan", "idle"),
    ];
    const tasks = new Map([
      [
        "mounir",
        [
          { id: "done", title: "Finished", status: "completed" },
          { id: "active", title: "Research trends", status: "running" },
        ],
      ],
      ["badr", [{ id: "queued", title: "Review brief", status: "queued" }]],
    ]);

    const model = buildDashboardModel(workers, [marketing], tasks);

    expect(model.summary).toEqual({
      workers: 7,
      running: 1,
      idle: 2,
      waiting: 1,
      meeting: 1,
      paused: 1,
      errors: 1,
      tasks: 2,
      workstations: 1,
    });
    expect(model.workers.map(({ worker: item }) => item.name)).toEqual([
      "Amal",
      "Badr",
      "Cora",
      "Dina",
      "Evan",
      "Mounir",
      "Zara",
    ]);
    expect(
      model.workers.find(({ worker: item }) => item.name === "Mounir")
        ?.currentTask?.title,
    ).toBe("Research trends");
    expect(model.workers.at(-1)?.domain).toBe("Unassigned domain");
  });

  it("returns a stable empty view when no workers exist", () => {
    expect(buildDashboardModel([], [], new Map())).toEqual({
      summary: {
        workers: 0,
        running: 0,
        idle: 0,
        waiting: 0,
        meeting: 0,
        paused: 0,
        errors: 0,
        tasks: 0,
        workstations: 0,
      },
      workers: [],
    });
  });
});
