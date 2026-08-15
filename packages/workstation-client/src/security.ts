export interface WorkstationSecurityPolicy {
  readonly version: 1;
  readonly readOnlyRootFilesystem: true;
  readonly networkMode: "none";
  readonly ipcMode: "private";
  readonly dropCapabilities: readonly ["ALL"];
  readonly noNewPrivileges: true;
  readonly tmpfsBytes: number;
  readonly sharedMemoryBytes: number;
}

export const DEFAULT_WORKSTATION_SECURITY_POLICY: WorkstationSecurityPolicy =
  Object.freeze({
    version: 1,
    readOnlyRootFilesystem: true,
    networkMode: "none",
    ipcMode: "private",
    dropCapabilities: Object.freeze(["ALL"] as const),
    noNewPrivileges: true,
    tmpfsBytes: 67_108_864,
    sharedMemoryBytes: 67_108_864,
  });
