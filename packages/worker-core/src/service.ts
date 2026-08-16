import type {
  CreateWorkerInput,
  UpdateWorkerInput,
  Worker,
  WorkerStatus,
} from "@1122/worker-protocol";
import type { EventBus } from "@1122/events";

import {
  InvalidWorkerStateError,
  WorkerNotFoundError,
  WorkerNotReadyError,
} from "./errors.js";
import type { WorkerRepository } from "./repository.js";
import { transitionWorkerState } from "./state-machine.js";

export class WorkerService {
  constructor(
    private readonly repository: WorkerRepository,
    private readonly eventBus: EventBus,
  ) {}

  async create(input: CreateWorkerInput): Promise<Worker> {
    const result = await this.repository.create(input);
    await this.eventBus.publish(result.event);
    return result.worker;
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
    const current = await this.repository.findById(id);
    if (!current) throw new WorkerNotFoundError(id);
    const transition =
      current.status === "offline"
        ? undefined
        : transitionWorkerState(current.status, "offline");
    const result = await this.repository.softDelete(
      id,
      current.status,
      transition?.eventType,
    );
    if (!result.deleted) throw new WorkerNotFoundError(id);
    if (result.event) await this.eventBus.publish(result.event);
  }

  async activate(id: string): Promise<Worker> {
    await this.get(id);
    if (!(await this.repository.isReadyForActivation(id)))
      throw new WorkerNotReadyError();
    const provisioning = await this.transition(id, "provisioning");
    return this.transition(provisioning.id, "ready");
  }

  pause(id: string): Promise<Worker> {
    return this.transition(id, "paused");
  }

  resume(id: string): Promise<Worker> {
    return this.transition(id, "ready");
  }

  async transition(id: string, target: WorkerStatus): Promise<Worker> {
    const current = await this.repository.findById(id);
    if (!current) throw new WorkerNotFoundError(id);
    const transition = transitionWorkerState(current.status, target);
    const result = await this.repository.transitionStatus(
      id,
      transition.from,
      transition.to,
      transition.eventType,
    );
    if (result) {
      await this.eventBus.publish(result.event);
      return result.worker;
    }

    const latest = await this.repository.findById(id);
    if (!latest) throw new WorkerNotFoundError(id);
    throw new InvalidWorkerStateError(`transition to ${target}`, latest.status);
  }
}
