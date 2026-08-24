import { createPrivateKey } from "node:crypto";
import { describe, expect, it } from "vitest";

import { createWorkerSshIdentity } from "../apps/api/src/worker-configuration/worker-configuration.service.js";

describe("worker remote-server SSH identity", () => {
  it("creates an OpenSSH Ed25519 public key and a valid private key", () => {
    const workerId = "22222222-2222-4222-8222-222222222222";
    const identity = createWorkerSshIdentity(workerId);

    expect(identity.publicKey).toMatch(
      new RegExp(`^ssh-ed25519 [A-Za-z0-9+/=]+ 1122-worker-${workerId}$`, "u"),
    );
    expect(createPrivateKey(identity.privateKeyPem).asymmetricKeyType).toBe(
      "ed25519",
    );
  });
});
