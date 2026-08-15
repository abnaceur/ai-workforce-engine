import { createHash } from "node:crypto";
import type { JsonValue } from "@1122/task-protocol";
import type { IngestKnowledgeInput, LoadedKnowledgeContent, PreparedKnowledgeResource, RetrieveKnowledgeInput } from "./contracts.js";
import { KnowledgeValidationError } from "./errors.js";

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MEDIA = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;
const HASH = /^[a-f0-9]{64}$/;
const TAG = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/;

function metadata(value: Readonly<Record<string, JsonValue>> | undefined): Readonly<Record<string, JsonValue>> {
  const normalized = value ?? {};
  let encoded: string;
  try { encoded = JSON.stringify(normalized); } catch { throw new KnowledgeValidationError(); }
  if (typeof normalized !== "object" || normalized === null || Array.isArray(normalized) || typeof encoded !== "string" || Buffer.byteLength(encoded) > 16_384)
    throw new KnowledgeValidationError();
  return Object.freeze({ ...normalized });
}

function tags(value: readonly string[] | undefined): readonly string[] {
  if (value !== undefined && !Array.isArray(value)) throw new KnowledgeValidationError();
  const normalized = (value ?? []).map((tag) => tag.trim().toLowerCase());
  if (normalized.length > 50 || normalized.some((tag) => tag.length > 64 || !TAG.test(tag)) || new Set(normalized).size !== normalized.length)
    throw new KnowledgeValidationError();
  return Object.freeze(normalized);
}

export function chunkKnowledgeText(content: string, maximum = 2_000): readonly string[] {
  if (!Number.isInteger(maximum) || maximum < 500 || maximum > 10_000 || !content.trim()) throw new KnowledgeValidationError();
  const normalized = content.replace(/\r\n?/g, "\n").trim();
  const chunks: string[] = [];
  let remaining = normalized;
  while (remaining.length > maximum) {
    const window = remaining.slice(0, maximum + 1);
    const paragraph = window.lastIndexOf("\n\n");
    const whitespace = window.lastIndexOf(" ");
    const split = paragraph >= Math.floor(maximum * 0.5) ? paragraph : whitespace >= Math.floor(maximum * 0.5) ? whitespace : maximum;
    chunks.push(remaining.slice(0, split).trim());
    remaining = remaining.slice(split).trimStart();
  }
  if (remaining) chunks.push(remaining);
  return Object.freeze(chunks);
}

export function prepareKnowledge(input: IngestKnowledgeInput, loaded: LoadedKnowledgeContent): PreparedKnowledgeResource {
  const slug = input.slug.trim().toLowerCase();
  const title = input.title.trim();
  if (!UUID.test(input.workerId) || !SLUG.test(slug) || slug.length > 100 || !title || title.length > 300 || !Number.isSafeInteger(input.version) || input.version < 1 || !MEDIA.test(loaded.mediaType) || !HASH.test(loaded.contentHash) || loaded.kind !== input.source.kind || (loaded.workspaceFileId && !UUID.test(loaded.workspaceFileId)))
    throw new KnowledgeValidationError();
  const normalizedTags = tags(input.tags);
  const normalizedMetadata = metadata(input.metadata);
  const chunks = chunkKnowledgeText(loaded.content).map((content) => Object.freeze({ content, contentHash: createHash("sha256").update(content).digest("hex") }));
  const definitionHash = createHash("sha256").update(JSON.stringify({ workerId: input.workerId, slug, title, version: input.version, kind: loaded.kind, workspaceFileId: loaded.workspaceFileId ?? null, mediaType: loaded.mediaType, contentHash: loaded.contentHash, tags: normalizedTags, metadata: normalizedMetadata })).digest("hex");
  return Object.freeze({ workerId: input.workerId, slug, title, version: input.version, loaded, tags: normalizedTags, metadata: normalizedMetadata, chunks: Object.freeze(chunks), definitionHash });
}

export function normalizeKnowledgeQuery(input: RetrieveKnowledgeInput) {
  const query = input.query?.trim() ?? "";
  const normalizedTags = tags(input.tags);
  const limit = input.limit ?? 10;
  if (!UUID.test(input.workerId) || (!query && normalizedTags.length === 0) || query.length > 2_000 || !Number.isInteger(limit) || limit < 1 || limit > 50) throw new KnowledgeValidationError();
  return Object.freeze({ workerId: input.workerId, query, tags: normalizedTags, limit });
}

export function validateKnowledgeIdentity(workerId: string, value: string, slug = false): void {
  if (!UUID.test(workerId) || (slug ? !SLUG.test(value) || value.length > 100 : !UUID.test(value))) throw new KnowledgeValidationError();
}
