import type { EventBus } from "@1122/events";
import type {
  ClaimTaskInput,
  CreateTaskInput,
  FailTaskInput,
  JsonValue,
  Task,
  TaskRun,
} from "@1122/task-protocol";

import { TaskNotFoundError } from "./errors.js";
import type { TaskRepository } from "./repository.js";

export interface ClaimedTask {
  readonly task: Task;
  readonly run: TaskRun;
}

export class TaskService {
  constructor(
    private readonly repository: TaskRepository,
    private readonly eventBus: EventBus,
  ) {}

  create(input: CreateTaskInput): Promise<Task> {
    return this.queue(input);
  }

  async queue(input: CreateTaskInput): Promise<Task> {
    const result = await this.repository.queue(input);
    await this.eventBus.publish(result.event);
    return result.task;
  }

  async get(id: string): Promise<Task> {
    const task = await this.repository.findById(id);
    if (!task) throw new TaskNotFoundError();
    return task;
  }

  findByIdempotency(
    workerId: string,
    idempotencyKey: string,
  ): Promise<Task | undefined> {
    return this.repository.findByIdempotency(workerId, idempotencyKey);
  }

  list(workerId: string): Promise<readonly Task[]> {
    return this.repository.list(workerId);
  }

  async claim(id: string, input: ClaimTaskInput): Promise<ClaimedTask> {
    return this.publishRun(await this.repository.claim(id, input));
  }

  async run(id: string, runId: string): Promise<ClaimedTask> {
    return this.publishRun(await this.repository.start(id, runId));
  }

  async wait(id: string, runId: string, reason: string): Promise<ClaimedTask> {
    return this.publishRun(await this.repository.wait(id, runId, reason));
  }

  async resume(id: string, runId: string): Promise<ClaimedTask> {
    return this.publishRun(await this.repository.resume(id, runId));
  }

  async complete(
    id: string,
    runId: string,
    output?: JsonValue,
  ): Promise<ClaimedTask> {
    return this.publishRun(await this.repository.complete(id, runId, output));
  }

  async fail(
    id: string,
    runId: string,
    input: FailTaskInput,
  ): Promise<ClaimedTask> {
    return this.publishRun(await this.repository.fail(id, runId, input));
  }

  async cancel(id: string): Promise<Task> {
    const result = await this.repository.cancel(id);
    await this.eventBus.publish(result.event);
    return result.task;
  }

  async retry(id: string): Promise<Task> {
    const result = await this.repository.retry(id);
    await this.eventBus.publish(result.event);
    return result.task;
  }

  private async publishRun(result: {
    readonly task: Task;
    readonly run: TaskRun;
    readonly event: Parameters<EventBus["publish"]>[0];
  }): Promise<ClaimedTask> {
    await this.eventBus.publish(result.event);
    return Object.freeze({ task: result.task, run: result.run });
  }
}
