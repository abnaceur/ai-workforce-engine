import type { Domain, Worker, WorkerStatus } from "@1122/worker-protocol";

export interface DashboardTask {
  readonly id: string;
  readonly title: string;
  readonly status: string;
}

export interface DashboardWorker {
  readonly worker: Worker;
  readonly domain: string;
  readonly currentTask?: DashboardTask;
}

export interface DashboardSummary {
  readonly workers: number;
  readonly running: number;
  readonly idle: number;
  readonly waiting: number;
  readonly meeting: number;
  readonly paused: number;
  readonly errors: number;
  readonly tasks: number;
  readonly workstations: number;
}

export interface DashboardModel {
  readonly summary: DashboardSummary;
  readonly workers: readonly DashboardWorker[];
}

const ACTIVE_TASK = new Set(["queued", "running", "waiting"]);

function countStatus(workers: readonly Worker[], status: WorkerStatus): number {
  return workers.filter((worker) => worker.status === status).length;
}

export function buildDashboardModel(
  workers: readonly Worker[],
  domains: readonly Domain[],
  tasks: ReadonlyMap<string, readonly DashboardTask[]>,
): DashboardModel {
  const domainNames = new Map(
    domains.map((domain) => [domain.id, domain.name]),
  );
  const cards = workers
    .map((worker) => ({
      worker,
      domain: domainNames.get(worker.domainId) ?? "Unassigned domain",
      currentTask: tasks
        .get(worker.id)
        ?.find((task) => ACTIVE_TASK.has(task.status)),
    }))
    .sort((left, right) => left.worker.name.localeCompare(right.worker.name));
  const activeTasks = [...tasks.values()].reduce(
    (count, workerTasks) =>
      count + workerTasks.filter((task) => ACTIVE_TASK.has(task.status)).length,
    0,
  );
  return Object.freeze({
    summary: Object.freeze({
      workers: workers.length,
      running: countStatus(workers, "working"),
      idle: countStatus(workers, "idle") + countStatus(workers, "ready"),
      waiting: countStatus(workers, "waiting"),
      meeting: countStatus(workers, "meeting"),
      paused: countStatus(workers, "paused"),
      errors: countStatus(workers, "error"),
      tasks: activeTasks,
      workstations: workers.filter(({ workstationProfileId }) =>
        Boolean(workstationProfileId),
      ).length,
    }),
    workers: Object.freeze(cards),
  });
}
