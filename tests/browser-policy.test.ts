import {
  assertBrowserUrlAllowed,
  createBrowserTools,
  normalizeBrowserPolicy,
  PlaywrightBrowserCapability,
} from "@1122/browser";
import { ToolRegistry } from "@1122/tools";
import { describe, expect, it } from "vitest";

describe("browser security policy", () => {
  it("enforces exact/wildcard domains and denies private networks by default", async () => {
    const exact = normalizeBrowserPolicy({ allowedDomains: ["localhost"] });
    await expect(
      assertBrowserUrlAllowed("http://localhost/private", exact),
    ).rejects.toMatchObject({ code: "BROWSER_NAVIGATION_DENIED" });
    const wildcard = normalizeBrowserPolicy({
      allowedDomains: ["*.example.com"],
      allowPrivateNetworks: true,
    });
    await expect(
      assertBrowserUrlAllowed("https://example.com", wildcard),
    ).rejects.toMatchObject({ code: "BROWSER_NAVIGATION_DENIED" });
    await expect(
      assertBrowserUrlAllowed("https://www.example.com/path", wildcard),
    ).resolves.toBeInstanceOf(URL);
    await expect(
      assertBrowserUrlAllowed("file:///etc/passwd", wildcard),
    ).rejects.toMatchObject({ code: "BROWSER_NAVIGATION_DENIED" });
  });

  it("exposes separately permissioned auditable worker operations", () => {
    const browser = new PlaywrightBrowserCapability({
      artifactStore: {
        assertOwnership: async () => undefined,
        read: async () => new Uint8Array(),
        write: async () => undefined,
      },
      policy: () => ({ allowedDomains: ["example.com"] }),
    });
    const registry = new ToolRegistry();
    createBrowserTools(browser).forEach((tool) => registry.register(tool));
    expect(registry.list()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "browser.navigate",
          permissions: ["browser.navigate"],
        }),
        expect.objectContaining({
          name: "browser.download",
          permissions: ["browser.download"],
        }),
        expect.objectContaining({
          name: "browser.upload",
          permissions: ["browser.upload"],
        }),
      ]),
    );
  });
});
