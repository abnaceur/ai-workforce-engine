import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import {
  PlaywrightBrowserCapability,
  type BrowserArtifactStore,
} from "@1122/browser";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

class MemoryArtifacts implements BrowserArtifactStore {
  readonly files = new Map<string, Uint8Array>();
  async assertOwnership(workerId: string, workstationId: string) {
    if (
      workerId !== "worker-browser" ||
      workstationId !== "workstation-browser"
    )
      throw new Error("forbidden");
  }
  async read(input: {
    workerId: string;
    workstationId: string;
    path: string;
    maxBytes: number;
  }) {
    await this.assertOwnership(input.workerId, input.workstationId);
    const value = this.files.get(input.path);
    if (!value) throw new Error("missing");
    if (value.byteLength > input.maxBytes) throw new Error("too large");
    return value;
  }
  async write(input: {
    workerId: string;
    workstationId: string;
    path: string;
    content: Uint8Array;
  }) {
    await this.assertOwnership(input.workerId, input.workstationId);
    this.files.set(input.path, Uint8Array.from(input.content));
  }
}

describe("real Playwright worker browser", () => {
  let server: Server | undefined;
  let baseUrl = "";

  beforeAll(async () => {
    server = createServer((request, response) => {
      if (request.url === "/file") {
        response.writeHead(200, {
          "content-type": "text/plain",
          "content-disposition": "attachment; filename=research.txt",
        });
        response.end("evidence-backed 1122 research");
        return;
      }
      if (request.url === "/large") {
        response.writeHead(200, {
          "content-type": "application/octet-stream",
          "content-disposition": "attachment; filename=large.bin",
        });
        response.end(Buffer.alloc(200_000, 1));
        return;
      }
      if (request.url === "/next") {
        response.writeHead(200, { "content-type": "text/html" });
        response.end("<title>Next</title><main>Next allowed page</main>");
        return;
      }
      response.writeHead(200, { "content-type": "text/html" });
      response.end(`<!doctype html><html><head><title>Controlled research</title></head>
        <body><main id="content">Initial page</main>
        <input id="name"><button id="copy" onclick="document.querySelector('#content').textContent=document.querySelector('#name').value">Copy</button>
        <a id="download" href="/file" download>Download</a>
        <a id="large" href="/large" download>Large</a>
        <input id="upload" type="file" onchange="document.querySelector('#uploaded').textContent=this.files[0].name">
        <span id="uploaded"></span><a id="next" href="/next">Next</a></body></html>`);
    });
    await new Promise<void>((resolve, reject) => {
      server?.once("error", reject);
      server?.listen(0, "127.0.0.1", resolve);
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server?.close((error) => (error ? reject(error) : resolve())),
    );
  });

  it("navigates, clicks, types, reads, downloads, uploads, and screenshots", async () => {
    const artifacts = new MemoryArtifacts();
    artifacts.files.set(
      "/workspace/inbox/brief.txt",
      Buffer.from("approved brief"),
    );
    const browser = new PlaywrightBrowserCapability({
      artifactStore: artifacts,
      policy: () => ({
        allowedDomains: ["127.0.0.1"],
        allowPrivateNetworks: true,
        timeoutMs: 10_000,
        maxArtifactBytes: 100_000,
      }),
    });
    try {
      const session = await browser.open(
        "worker-browser",
        "workstation-browser",
        baseUrl,
      );
      expect(session.title).toBe("Controlled research");
      await browser.type(
        "worker-browser",
        session.id,
        "#name",
        "1122 evidence",
      );
      await browser.click("worker-browser", session.id, "#copy");
      await expect(
        browser.readPage("worker-browser", session.id),
      ).resolves.toMatchObject({
        text: expect.stringContaining("1122 evidence"),
      });
      const downloaded = await browser.download(
        "worker-browser",
        session.id,
        "#download",
      );
      expect(
        Buffer.from(artifacts.files.get(downloaded.path) ?? []).toString(),
      ).toBe("evidence-backed 1122 research");
      await expect(
        browser.download("worker-browser", session.id, "#large"),
      ).rejects.toMatchObject({ code: "BROWSER_ARTIFACT_LIMIT" });
      await browser.upload(
        "worker-browser",
        session.id,
        "#upload",
        "/workspace/inbox/brief.txt",
      );
      await expect(
        browser.readPage("worker-browser", session.id),
      ).resolves.toMatchObject({
        text: expect.stringContaining("brief.txt"),
      });
      const screenshot = await browser.screenshot("worker-browser", session.id);
      expect(artifacts.files.get(screenshot.path)?.byteLength).toBeGreaterThan(
        0,
      );
      await expect(
        browser.navigate(
          "worker-browser",
          session.id,
          baseUrl.replace("127.0.0.1", "localhost"),
        ),
      ).rejects.toMatchObject({ code: "BROWSER_NAVIGATION_DENIED" });
      await browser.navigate("worker-browser", session.id, `${baseUrl}/next`);
      await expect(
        browser.readPage("worker-browser", session.id),
      ).resolves.toMatchObject({
        title: "Next",
        text: "Next allowed page",
      });
      await expect(
        browser.readPage("another-worker", session.id),
      ).rejects.toMatchObject({ code: "BROWSER_SESSION_FORBIDDEN" });
      await browser.close("worker-browser", session.id);
    } finally {
      await browser.shutdown();
    }
  }, 60_000);
});
