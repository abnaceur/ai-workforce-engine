export interface BrowserPolicy {
  readonly allowedDomains: readonly string[];
  readonly allowPrivateNetworks?: boolean;
  readonly timeoutMs?: number;
  readonly maxPageBytes?: number;
  readonly maxArtifactBytes?: number;
}

export interface BrowserSession {
  readonly id: string;
  readonly workerId: string;
  readonly workstationId: string;
  readonly url: string;
  readonly title: string;
  readonly createdAt: Date;
}

export interface BrowserPageContent {
  readonly url: string;
  readonly title: string;
  readonly text: string;
}

export interface BrowserArtifact {
  readonly path: string;
  readonly sizeBytes: number;
  readonly mediaType: string;
}

export interface BrowserArtifactStore {
  assertOwnership(workerId: string, workstationId: string): Promise<void>;
  read(input: {
    readonly workerId: string;
    readonly workstationId: string;
    readonly path: string;
    readonly maxBytes: number;
  }): Promise<Uint8Array>;
  write(input: {
    readonly workerId: string;
    readonly workstationId: string;
    readonly path: string;
    readonly content: Uint8Array;
  }): Promise<void>;
}
