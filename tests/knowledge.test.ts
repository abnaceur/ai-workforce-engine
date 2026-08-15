import { createHash, randomUUID } from "node:crypto";
import {
  chunkKnowledgeText,
  CompositeKnowledgeContentLoader,
  InlineKnowledgeContentLoader,
  KnowledgeSourceError,
  KnowledgeValidationError,
  normalizeKnowledgeQuery,
  prepareKnowledge,
  WorkspaceKnowledgeContentLoader,
} from "@1122/knowledge";
import { describe, expect, it } from "vitest";

describe("knowledge ingestion contracts", () => {
  it("loads inline and verified workspace text through replaceable loaders", async () => {
    const inline = new InlineKnowledgeContentLoader();
    const bytes = Buffer.from("Approved brand guidance", "utf8");
    const workspace = new WorkspaceKnowledgeContentLoader({
      read: async () => ({
        metadata: { id: randomUUID(), mediaType: "text/markdown", sha256: createHash("sha256").update(bytes).digest("hex") },
        contentBase64: bytes.toString("base64"),
      }),
    });
    const fileId = randomUUID();
    const exactWorkspace = new WorkspaceKnowledgeContentLoader({
      read: async () => ({ metadata: { id: fileId, mediaType: "text/markdown", sha256: createHash("sha256").update(bytes).digest("hex") }, contentBase64: bytes.toString("base64") }),
    });
    const composite = new CompositeKnowledgeContentLoader([inline, exactWorkspace]);
    await expect(composite.load(randomUUID(), { kind: "inline", mediaType: "text/plain", content: " Reference " })).resolves.toMatchObject({ kind: "inline", content: "Reference" });
    await expect(composite.load(randomUUID(), { kind: "workspace_file", workstationId: randomUUID(), workspaceFileId: fileId })).resolves.toMatchObject({ kind: "workspace_file", workspaceFileId: fileId, content: "Approved brand guidance" });
    await expect(workspace.load(randomUUID(), { kind: "workspace_file", workstationId: randomUUID(), workspaceFileId: fileId })).rejects.toBeInstanceOf(KnowledgeSourceError);
  });

  it("chunks deterministically and validates immutable definitions and bounded retrieval", async () => {
    const content = `${"alpha ".repeat(260)}\n\n${"beta ".repeat(260)}`;
    const chunks = chunkKnowledgeText(content, 1_000);
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks.every((chunk) => chunk.length <= 1_000)).toBe(true);
    const input = { workerId: randomUUID(), slug: "brand-guide", title: "Brand Guide", version: 1, source: { kind: "inline" as const, mediaType: "text/markdown", content }, tags: ["brand"] };
    const loaded = await new InlineKnowledgeContentLoader().load(input.workerId, input.source);
    expect(prepareKnowledge(input, loaded)).toMatchObject({ slug: "brand-guide", version: 1, chunks: expect.any(Array) });
    expect(() => normalizeKnowledgeQuery({ workerId: input.workerId })).toThrowError(KnowledgeValidationError);
    expect(() => normalizeKnowledgeQuery({ workerId: input.workerId, query: "brand", limit: 51 })).toThrowError(KnowledgeValidationError);
    expect(() => prepareKnowledge({ ...input, version: 0 }, loaded)).toThrowError(KnowledgeValidationError);
    expect(() => prepareKnowledge({ ...input, tags: ["brand", "brand"] }, loaded)).toThrowError(KnowledgeValidationError);
    const circular: Record<string, unknown> = {}; circular.self = circular;
    expect(() => prepareKnowledge({ ...input, metadata: circular as never }, loaded)).toThrowError(KnowledgeValidationError);
  });
});
