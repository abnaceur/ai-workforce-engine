import type { WorkstationManager } from "@1122/workstation-client";

import type { BrowserArtifactStore } from "./contracts.js";
import { BrowserCapabilityError } from "./errors.js";

export class WorkstationBrowserArtifactStore implements BrowserArtifactStore {
  constructor(private readonly workstations: WorkstationManager) {}

  async assertOwnership(
    workerId: string,
    workstationId: string,
  ): Promise<void> {
    const workstation = await this.workstations.status(workstationId);
    if (workstation.workerId !== workerId || workstation.status !== "running")
      throw new BrowserCapabilityError(
        "BROWSER_SESSION_FORBIDDEN",
        "A running worker-owned workstation is required",
      );
  }

  async read(input: {
    readonly workerId: string;
    readonly workstationId: string;
    readonly path: string;
    readonly maxBytes: number;
  }): Promise<Uint8Array> {
    await this.assertOwnership(input.workerId, input.workstationId);
    const file = await this.workstations.readFile({
      workstationId: input.workstationId,
      path: input.path,
      maxBytes: input.maxBytes,
    });
    const bytes = Buffer.from(file.contentBase64, "base64");
    if (bytes.byteLength !== file.size)
      throw new BrowserCapabilityError(
        "BROWSER_REQUEST_INVALID",
        "Workspace artifact is corrupt",
      );
    return bytes;
  }

  async write(input: {
    readonly workerId: string;
    readonly workstationId: string;
    readonly path: string;
    readonly content: Uint8Array;
  }): Promise<void> {
    await this.assertOwnership(input.workerId, input.workstationId);
    await this.workstations.writeFile({
      workstationId: input.workstationId,
      path: input.path,
      contentBase64: Buffer.from(input.content).toString("base64"),
    });
  }
}
