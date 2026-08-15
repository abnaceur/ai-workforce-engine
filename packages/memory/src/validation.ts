import type { JsonValue } from "@1122/task-protocol";

import {
  MEMORY_CLASSES,
  type CreateMemoryInput,
  type MemoryClass,
  type RetrieveMemoryInput,
} from "./contracts.js";
import { MemoryValidationError } from "./errors.js";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TAG = /^[a-z0-9][a-z0-9_-]{0,63}$/;

function jsonObject(value: Readonly<Record<string, JsonValue>>): void {
  if (Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype)
    throw new MemoryValidationError("Memory metadata must be a JSON object");
  const seen = new WeakSet<object>();
  const visit = (candidate: unknown, depth: number): void => {
    if (depth > 50) throw new MemoryValidationError("Memory metadata is too deep");
    if (candidate === null || ["string", "boolean"].includes(typeof candidate)) return;
    if (typeof candidate === "number") {
      if (!Number.isFinite(candidate)) throw new MemoryValidationError();
      return;
    }
    if (typeof candidate !== "object" || seen.has(candidate))
      throw new MemoryValidationError();
    const prototype = Object.getPrototypeOf(candidate);
    if (!Array.isArray(candidate) && prototype !== Object.prototype && prototype !== null)
      throw new MemoryValidationError();
    seen.add(candidate);
    for (const child of Array.isArray(candidate)
      ? candidate
      : Object.values(candidate as Record<string, unknown>)) visit(child, depth + 1);
    seen.delete(candidate);
  };
  visit(value, 0);
  if (Buffer.byteLength(JSON.stringify(value)) > 65_536)
    throw new MemoryValidationError("Memory metadata is too large");
}

function tags(values: readonly string[] = []): readonly string[] {
  if (!Array.isArray(values) || values.length > 50) throw new MemoryValidationError();
  const normalized = values.map((value) => value.trim().toLowerCase());
  if (normalized.some((value) => !TAG.test(value)) || new Set(normalized).size !== normalized.length)
    throw new MemoryValidationError("Memory tags are invalid");
  return Object.freeze(normalized);
}

export function validateMemoryId(id: string): void {
  if (!UUID.test(id)) throw new MemoryValidationError("Memory id must be a UUID");
}

export function normalizeCreateMemoryInput(input: CreateMemoryInput) {
  if (!UUID.test(input.workerId) || (input.taskId && !UUID.test(input.taskId)))
    throw new MemoryValidationError("Memory references must be UUIDs");
  if (!MEMORY_CLASSES.includes(input.class)) throw new MemoryValidationError();
  const source = input.source.trim();
  const content = input.content.trim();
  const importance = input.importance ?? 0.5;
  if (!source || source.length > 500 || !content || content.length > 100_000)
    throw new MemoryValidationError("Memory source or content is invalid");
  if (!Number.isFinite(importance) || importance < 0 || importance > 1)
    throw new MemoryValidationError("Memory importance is invalid");
  const metadata = input.metadata ?? {};
  jsonObject(metadata);
  return Object.freeze({
    ...input,
    source,
    content,
    importance,
    tags: tags(input.tags),
    metadata: Object.freeze({ ...metadata }),
  });
}

export function normalizeRetrieveMemoryInput(input: RetrieveMemoryInput) {
  if (!UUID.test(input.workerId)) throw new MemoryValidationError("Worker id must be a UUID");
  const query = input.query?.trim() ?? "";
  const normalizedTags = tags(input.tags);
  if ((!query && normalizedTags.length === 0) || query.length > 2_000)
    throw new MemoryValidationError("Memory retrieval requires a bounded query or tag");
  const classes = input.classes ?? [];
  if (
    !Array.isArray(classes) ||
    classes.some((value) => !MEMORY_CLASSES.includes(value as MemoryClass)) ||
    new Set(classes).size !== classes.length
  ) throw new MemoryValidationError("Memory classes are invalid");
  const minimumImportance = input.minimumImportance ?? 0;
  const limit = input.limit ?? 10;
  if (
    !Number.isFinite(minimumImportance) ||
    minimumImportance < 0 ||
    minimumImportance > 1 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 50
  ) throw new MemoryValidationError();
  return Object.freeze({
    workerId: input.workerId,
    query,
    classes: Object.freeze([...classes]),
    tags: normalizedTags,
    minimumImportance,
    limit,
  });
}
