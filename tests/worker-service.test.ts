import { randomUUID } from "node:crypto";

import {
  InvalidWorkerStateError,
  WorkerNotFoundError,
  WorkerNotReadyError,
  WorkerService,
  type WorkerRepository,
} from "@1122/worker-core";
import {
  createDomainEvent,
  InMemoryEventBus,
  type AnyDomainEvent,
  type WorkerLifecycleEventType,
} from "@1122/events";
import type {
  CreateWorkerInput,
  UpdateWorkerInput,
  Worker,
  WorkerStatus,
} from "@1122/worker-protocol";
import { beforeEach, describe, expect, it } from "vitest";

function makeWorker(overrides: Partial<Worker> = {}): Worker {
  const now = new Date("2026-08-15T00:00:00.000Z");
  return {
    id: randomUUID(),
    slug: "mounir",
    name: "Mounir",
    role: "Digital Marketing Agent",
    domainId: randomUUID(),
    runtimeProfileId: "codex-default",
    status: "draft",
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

class MemoryWorkerRepository implements WorkerRepository {
  worker: Worker | undefined;
  readyForActivation = true;
  readonly events: Array<{
    readonly type: string;
    readonly from: WorkerStatus;
    readonly to: WorkerStatus;
  }> = [];

  async create(input: CreateWorkerInput) {
    this.worker = makeWorker(input);
    return {
      worker: this.worker,
      event: createDomainEvent({
        type: "worker.created",
        subject: { kind: "worker", id: this.worker.id },
        data: { workerId: this.worker.id, status: "draft" },
      }),
    };
  }

  async list(): Promise<readonly Worker[]> {
    return this.worker ? [this.worker] : [];
  }

  async findById(id: string): Promise<Worker | undefined> {
    return this.worker?.id === id ? this.worker : undefined;
  }

  async isReadyForActivation(id: string): Promise<boolean> {
    return this.readyForActivation && this.worker?.id === id;
  }

  async update(
    id: string,
    input: UpdateWorkerInput,
  ): Promise<Worker | undefined> {
    if (this.worker?.id !== id) return undefined;
    this.worker = { ...this.worker, ...input } as Worker;
    return this.worker;
  }

  async softDelete(
    id: string,
    expected: WorkerStatus,
    eventType?: WorkerLifecycleEventType,
  ) {
    if (this.worker?.id !== id || this.worker.status !== expected)
      return { deleted: false };
    let event: AnyDomainEvent | undefined;
    if (eventType)
      this.events.push({ type: eventType, from: expected, to: "offline" });
    if (eventType)
      event = createDomainEvent({
        type: eventType,
        subject: { kind: "worker", id },
        data: { workerId: id, from: expected, to: "offline" },
      });
    this.worker = undefined;
    return { deleted: true, ...(event ? { event } : {}) };
  }

  async transitionStatus(
    id: string,
    expected: WorkerStatus,
    target: WorkerStatus,
    eventType: WorkerLifecycleEventType,
  ) {
    if (this.worker?.id !== id || this.worker.status !== expected)
      return undefined;
    this.worker = { ...this.worker, status: target };
    this.events.push({ type: eventType, from: expected, to: target });
    return {
      worker: this.worker,
      event: createDomainEvent({
        type: eventType,
        subject: { kind: "worker", id },
        data: { workerId: id, from: expected, to: target },
      }),
    };
  }
}

describe("WorkerService", () => {
  let repository: MemoryWorkerRepository;
  let service: WorkerService;

  beforeEach(() => {
    repository = new MemoryWorkerRepository();
    service = new WorkerService(repository, new InMemoryEventBus());
  });

  it("delegates worker CRUD while enforcing missing-worker errors", async () => {
    const created = await service.create({
      slug: "mounir",
      name: "Mounir",
      role: "Digital Marketing Agent",
      domainId: randomUUID(),
      runtimeProfileId: "codex-default",
    });

    expect(await service.get(created.id)).toBe(created);
    expect(await service.list()).toEqual([created]);
    expect(
      await service.update(created.id, {
        name: "Mounir 1122",
        languageCode: "ar-AE",
      }),
    ).toMatchObject({ name: "Mounir 1122", languageCode: "ar-AE" });
    await service.delete(created.id);
    await expect(service.get(created.id)).rejects.toBeInstanceOf(
      WorkerNotFoundError,
    );
    await expect(service.delete(created.id)).rejects.toBeInstanceOf(
      WorkerNotFoundError,
    );
  });

  it("supports activate, pause, and resume lifecycle actions", async () => {
    repository.worker = makeWorker();
    const workerId = repository.worker.id;

    expect((await service.activate(workerId)).status).toBe("ready");
    expect((await service.pause(workerId)).status).toBe("paused");
    expect((await service.resume(workerId)).status).toBe("ready");
    expect(repository.events).toEqual([
      { type: "worker.provisioning", from: "draft", to: "provisioning" },
      { type: "worker.ready", from: "provisioning", to: "ready" },
      { type: "worker.paused", from: "ready", to: "paused" },
      { type: "worker.ready", from: "paused", to: "ready" },
    ]);
  });

  it("rejects an invalid lifecycle action without changing state", async () => {
    repository.worker = makeWorker({ status: "draft" });

    await expect(service.resume(repository.worker.id)).rejects.toBeInstanceOf(
      InvalidWorkerStateError,
    );
    expect(repository.worker.status).toBe("draft");
  });

  it("blocks activation until recruitment readiness passes", async () => {
    repository.worker = makeWorker();
    repository.readyForActivation = false;

    await expect(service.activate(repository.worker.id)).rejects.toBeInstanceOf(
      WorkerNotReadyError,
    );
    expect(repository.worker.status).toBe("draft");
  });

  it("distinguishes a missing worker from a transition conflict", async () => {
    await expect(service.activate(randomUUID())).rejects.toBeInstanceOf(
      WorkerNotFoundError,
    );
  });
});
