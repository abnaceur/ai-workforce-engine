import type { EventBus } from "@1122/events";

import {
  NOOP_MEMORY_TELEMETRY,
  type CreateMemoryInput,
  type MemoryEntry,
  type MemoryTelemetry,
  type RetrievedMemory,
  type RetrieveMemoryInput,
} from "./contracts.js";
import { MemoryNotFoundError } from "./errors.js";
import type { MemoryMutationResult, MemoryRepository } from "./repository.js";

export class MemoryService {
  constructor(
    private readonly repository: MemoryRepository,
    private readonly eventBus: EventBus,
    private readonly telemetry: MemoryTelemetry = NOOP_MEMORY_TELEMETRY,
  ) {}

  async create(input: CreateMemoryInput): Promise<MemoryEntry> {
    return this.publish(await this.repository.create(input));
  }

  async get(workerId: string, id: string): Promise<MemoryEntry> {
    const value = await this.repository.findById(workerId, id);
    if (!value) throw new MemoryNotFoundError();
    return value;
  }

  async retrieve(input: RetrieveMemoryInput): Promise<readonly RetrievedMemory[]> {
    const results = await this.repository.retrieve(input);
    try {
      await this.telemetry.record("memory.retrieved", {
        workerId: input.workerId,
        resultCount: results.length,
      });
    } catch {
      // Telemetry cannot expose content or change retrieval semantics.
    }
    return results;
  }

  async remove(workerId: string, id: string): Promise<MemoryEntry> {
    return this.publish(await this.repository.remove(workerId, id));
  }

  private async publish(result: MemoryMutationResult): Promise<MemoryEntry> {
    await this.eventBus.publish(result.event);
    return result.entry;
  }
}
