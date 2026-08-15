import { createHash } from "node:crypto";
import type { KnowledgeSource, LoadedKnowledgeContent } from "./contracts.js";
import { KnowledgeSourceError } from "./errors.js";

const TEXT_MEDIA = new Set(["text/plain", "text/markdown", "text/csv", "application/json"]);
const MAX_BYTES = 5 * 1024 * 1024;

export interface KnowledgeContentLoader {
  supports(source: KnowledgeSource): boolean;
  load(workerId: string, source: KnowledgeSource): Promise<LoadedKnowledgeContent>;
}

export interface WorkspaceFileReader {
  read(workstationId: string, workerId: string, fileId: string): Promise<{
    readonly metadata: { readonly id: string; readonly mediaType: string; readonly sha256: string };
    readonly contentBase64: string;
  }>;
}

function verifiedText(content: Buffer, mediaType: string): string {
  if (!TEXT_MEDIA.has(mediaType) || content.length === 0 || content.length > MAX_BYTES)
    throw new KnowledgeSourceError();
  try {
    const value = new TextDecoder("utf-8", { fatal: true }).decode(content).trim();
    if (!value) throw new KnowledgeSourceError();
    return value;
  } catch (error) {
    if (error instanceof KnowledgeSourceError) throw error;
    throw new KnowledgeSourceError();
  }
}

export class InlineKnowledgeContentLoader implements KnowledgeContentLoader {
  supports(source: KnowledgeSource): boolean { return source.kind === "inline"; }
  async load(_workerId: string, source: KnowledgeSource): Promise<LoadedKnowledgeContent> {
    if (source.kind !== "inline" || typeof source.content !== "string") throw new KnowledgeSourceError();
    const bytes = Buffer.from(source.content, "utf8");
    const content = verifiedText(bytes, source.mediaType);
    return Object.freeze({ kind: "inline", mediaType: source.mediaType, content, contentHash: createHash("sha256").update(bytes).digest("hex") });
  }
}

export class WorkspaceKnowledgeContentLoader implements KnowledgeContentLoader {
  constructor(private readonly files: WorkspaceFileReader) {}
  supports(source: KnowledgeSource): boolean { return source.kind === "workspace_file"; }
  async load(workerId: string, source: KnowledgeSource): Promise<LoadedKnowledgeContent> {
    if (source.kind !== "workspace_file") throw new KnowledgeSourceError();
    const value = await this.files.read(source.workstationId, workerId, source.workspaceFileId);
    if (!value.contentBase64 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value.contentBase64))
      throw new KnowledgeSourceError();
    const bytes = Buffer.from(value.contentBase64, "base64");
    if (bytes.toString("base64") !== value.contentBase64)
      throw new KnowledgeSourceError();
    const hash = createHash("sha256").update(bytes).digest("hex");
    if (value.metadata.id !== source.workspaceFileId || hash !== value.metadata.sha256)
      throw new KnowledgeSourceError();
    return Object.freeze({ kind: "workspace_file", mediaType: value.metadata.mediaType, content: verifiedText(bytes, value.metadata.mediaType), contentHash: hash, workspaceFileId: source.workspaceFileId });
  }
}

export class CompositeKnowledgeContentLoader implements KnowledgeContentLoader {
  constructor(private readonly loaders: readonly KnowledgeContentLoader[]) {}
  supports(source: KnowledgeSource): boolean { return this.loaders.some((loader) => loader.supports(source)); }
  async load(workerId: string, source: KnowledgeSource): Promise<LoadedKnowledgeContent> {
    const loader = this.loaders.find((candidate) => candidate.supports(source));
    if (!loader) throw new KnowledgeSourceError();
    return loader.load(workerId, source);
  }
}
