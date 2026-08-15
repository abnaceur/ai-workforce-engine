import type { JsonValue } from "@1122/task-protocol";

export type KnowledgeSource =
  | Readonly<{ kind: "inline"; mediaType: string; content: string }>
  | Readonly<{ kind: "workspace_file"; workstationId: string; workspaceFileId: string }>;

export interface IngestKnowledgeInput {
  readonly workerId: string;
  readonly slug: string;
  readonly title: string;
  readonly version: number;
  readonly source: KnowledgeSource;
  readonly tags?: readonly string[];
  readonly metadata?: Readonly<Record<string, JsonValue>>;
}

export interface LoadedKnowledgeContent {
  readonly kind: KnowledgeSource["kind"];
  readonly mediaType: string;
  readonly content: string;
  readonly contentHash: string;
  readonly workspaceFileId?: string;
}

export interface KnowledgeChunk {
  readonly id: string;
  readonly resourceId: string;
  readonly ordinal: number;
  readonly content: string;
  readonly contentHash: string;
  readonly characterCount: number;
}

export interface KnowledgeResource {
  readonly id: string;
  readonly workerId: string;
  readonly slug: string;
  readonly title: string;
  readonly version: number;
  readonly sourceKind: KnowledgeSource["kind"];
  readonly workspaceFileId?: string;
  readonly mediaType: string;
  readonly contentHash: string;
  readonly tags: readonly string[];
  readonly metadata: Readonly<Record<string, JsonValue>>;
  readonly chunkCount: number;
  readonly createdAt: Date;
  readonly deletedAt?: Date;
}

export interface RetrieveKnowledgeInput {
  readonly workerId: string;
  readonly query?: string;
  readonly tags?: readonly string[];
  readonly limit?: number;
}

export interface RetrievedKnowledge {
  readonly resource: KnowledgeResource;
  readonly chunk: KnowledgeChunk;
  readonly relevance: number;
}

export interface PreparedKnowledgeResource {
  readonly workerId: string;
  readonly slug: string;
  readonly title: string;
  readonly version: number;
  readonly loaded: LoadedKnowledgeContent;
  readonly tags: readonly string[];
  readonly metadata: Readonly<Record<string, JsonValue>>;
  readonly chunks: readonly Readonly<{ content: string; contentHash: string }>[];
  readonly definitionHash: string;
}
