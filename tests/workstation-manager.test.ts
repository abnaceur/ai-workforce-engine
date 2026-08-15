import {
  HttpWorkstationManagerClient,
  WorkstationManagerClientError,
} from "@1122/workstation-client";
import { loadWorkstationManagerConfig } from "@1122/workstation-manager";
import { describe, expect, it, vi } from "vitest";

const token = "workstation-manager-test-token-1234567890";

describe("workstation manager transport", () => {
  it("sends the internal token only as an authenticated header", async () => {
    const requestFetch = vi.fn<typeof fetch>(async (input, init) => {
      expect(String(input)).toBe(
        "http://127.0.0.1:1125/workstations/123/status",
      );
      expect(init?.headers).toMatchObject({
        "x-workstation-manager-token": token,
      });
      expect(init?.body).toBeUndefined();
      return new Response(
        JSON.stringify({
          id: "123",
          workerId: "worker",
          profileId: "profile",
          containerId: "container",
          workspaceVolume: "volume",
          workspaceDirectories: ["inbox", "current", "output", "archive"],
          status: "running",
          health: "healthy",
          resourceLimits: {
            cpus: 1,
            memoryBytes: 1,
            pids: 1,
            workspaceBytes: 1,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });
    const client = new HttpWorkstationManagerClient({
      baseUrl: "http://127.0.0.1:1125",
      token,
      fetch: requestFetch,
    });

    await client.status("123/status");
    expect(requestFetch).toHaveBeenCalledOnce();
  });

  it("returns redacted typed errors and rejects unsafe endpoints or weak tokens", async () => {
    const client = new HttpWorkstationManagerClient({
      baseUrl: "https://manager.example",
      token,
      fetch: async () =>
        new Response(
          JSON.stringify({
            code: "WORKSTATION_NOT_FOUND",
            message: "internal docker detail must not propagate",
          }),
          { status: 404 },
        ),
    });
    const error = await client.status("missing").catch((value: unknown) => value);
    expect(error).toBeInstanceOf(WorkstationManagerClientError);
    expect(error).toMatchObject({
      status: 404,
      code: "WORKSTATION_NOT_FOUND",
    });
    expect(String(error)).not.toContain("internal docker detail");
    expect(
      () =>
        new HttpWorkstationManagerClient({
          baseUrl: "http://remote.example",
          token,
        }),
    ).toThrow("HTTPS");
    expect(
      () =>
        new HttpWorkstationManagerClient({
          baseUrl: "https://manager.example",
          token: "short",
        }),
    ).toThrow("32 characters");
  });

  it("fails fast when dedicated service startup configuration is invalid", () => {
    expect(
      loadWorkstationManagerConfig({
        WORKSTATION_MANAGER_SECRET: token,
      }),
    ).toEqual({ host: "127.0.0.1", port: 1125, token });
    expect(() =>
      loadWorkstationManagerConfig({
        WORKSTATION_MANAGER_SECRET: "weak",
      }),
    ).toThrow("32 characters");
    expect(() =>
      loadWorkstationManagerConfig({
        WORKSTATION_MANAGER_SECRET: token,
        WORKSTATION_MANAGER_PORT: "70000",
      }),
    ).toThrow("PORT");
  });
});
