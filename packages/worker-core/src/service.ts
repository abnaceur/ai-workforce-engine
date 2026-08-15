import type {
  CreateWorkerInput,
  UpdateWorkerInput,
  Worker,
  WorkerStatus,
} from "@1122/worker-protocol";

import { InvalidWorkerStateError, WorkerNotFoundError } from "./errors.js";
import type { WorkerRepository } from "./repository.js";

export class WorkerService {
  constructor(private readonly repository: WorkerRepository) {}

  create(input: CreateWorkerInput): Promise<Worker> {
    return this.repository.create(input);
  }

  list(): Promise<readonly Worker[]> {
    return this.repository.list();
  }

  async get(id: string): Promise<Worker> {
    const worker = await this.repository.findById(id);
    if (!worker) throw new WorkerNotFoundError(id);
    return worker;
  }

  async update(id: string, input: UpdateWorkerInput): Promise<Worker> {
    const worker = await this.repository.update(id, input);
    if (!worker) throw new WorkerNotFoundError(id);
    return worker;
  }

  async delete(id: string): Promise<void> {
    if (!(await this.repository.softDelete(id)))
      throw new WorkerNotFoundError(id);
  }

  activate(id: string): Promise<Worker> {
    return this.transition(id, "activate", ["draft"], "ready");
  }

  pause(id: string): Promise<Worker> {
    return this.transition(
      id,
      "pause",
      ["ready", "idle", "working", "waiting", "meeting", "error"],
      "paused",
    );
  }

  resume(id: string): Promise<Worker> {
    return this.transition(id, "resume", ["paused"], "ready");
  }

  private async transition(
    id: string,
    action: string,
    expected: readonly WorkerStatus[],
    target: WorkerStatus,
  ): Promise<Worker> {
    const worker = await this.repository.transitionStatus(id, expected, target);
    if (worker) return worker;

    const current = await this.repository.findById(id);
    if (!current) throw new WorkerNotFoundError(id);
    throw new InvalidWorkerStateError(action, current.status);
  }
}
