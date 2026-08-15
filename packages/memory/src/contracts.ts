import type { JsonValue } from "@1122/task-protocol";

export const MEMORY_CLASSES = [
  "working",
  "episodic",
  "semantic",
  "worker_profile",
  "domain_knowledge",
] as const;
export type MemoryClass = (typeof MEMORY_CLASSES)[number];

export interface MemoryEntry {
  readonly id: string;
  readonly workerId: string;
  readonly taskId?: string;
  readonly class: MemoryClass;
  readonly source: string;
  readonly content: string;
  readonly importance: number;
  readonly tags: readonly string[];
  readonly metadata: Readonly<Record<string, JsonValue>>;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly deletedAt?: Date;
}

export interface CreateMemoryInput {
  readonly workerId: string;
  readonly taskId?: string;
  readonly class: MemoryClass;
  readonly source: string;
  readonly content: string;
  readonly importance?: number;
  readonly tags?: readonly string[];
  readonly metadata?: Readonly<Record<string, JsonValue>>;
}

export interface RetrieveMemoryInput {
  readonly workerId: string;
  readonly query?: string;
  readonly classes?: readonly MemoryClass[];
  readonly tags?: readonly string[];
  readonly minimumImportance?: number;
  readonly limit?: number;
}

export interface RetrievedMemory {
  readonly entry: MemoryEntry;
  readonly relevance: number;
}

export type MemoryTelemetryEvent = "memory.retrieved";
export interface MemoryTelemetry {
  record(
    event: MemoryTelemetryEvent,
    attributes: Readonly<Record<string, string | number | boolean>>,
  ): void | Promise<void>;
}

export const NOOP_MEMORY_TELEMETRY: MemoryTelemetry = Object.freeze({
  record: () => undefined,
});
