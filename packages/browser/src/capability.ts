import { randomUUID } from "node:crypto";

import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
} from "playwright";

import type {
  BrowserArtifact,
  BrowserArtifactStore,
  BrowserPageContent,
  BrowserPolicy,
  BrowserSession,
} from "./contracts.js";
import { BrowserCapabilityError } from "./errors.js";
import {
  assertBrowserUrlAllowed,
  normalizeBrowserPolicy,
  type NormalizedBrowserPolicy,
} from "./policy.js";

interface ActiveSession {
  readonly value: BrowserSession;
  readonly context: BrowserContext;
  readonly page: Page;
  readonly policy: NormalizedBrowserPolicy;
}

export interface PlaywrightBrowserCapabilityOptions {
  readonly artifactStore: BrowserArtifactStore;
  readonly policy: (workerId: string) => BrowserPolicy | Promise<BrowserPolicy>;
  readonly launchBrowser?: () => Promise<Browser>;
  readonly idFactory?: () => string;
  readonly clock?: () => Date;
}

function input(value: string, name: string, maximum = 2_000): string {
  if (!value || value.length > maximum || /[\0\r\n]/.test(value))
    throw new BrowserCapabilityError(
      "BROWSER_REQUEST_INVALID",
      `${name} is invalid`,
    );
  return value;
}

function fileName(value: string): string {
  const safe = value.replace(/[^a-z0-9._-]+/gi, "-").replace(/^-+|-+$/g, "");
  return safe.slice(0, 150) || "artifact.bin";
}

function mediaType(name: string): string {
  if (/\.png$/i.test(name)) return "image/png";
  if (/\.jpe?g$/i.test(name)) return "image/jpeg";
  if (/\.pdf$/i.test(name)) return "application/pdf";
  if (/\.json$/i.test(name)) return "application/json";
  return "application/octet-stream";
}

export class PlaywrightBrowserCapability {
  private readonly sessions = new Map<string, ActiveSession>();
  private browser: Browser | undefined;
  private readonly launch: () => Promise<Browser>;
  private readonly idFactory: () => string;
  private readonly clock: () => Date;

  constructor(private readonly options: PlaywrightBrowserCapabilityOptions) {
    this.launch =
      options.launchBrowser ?? (() => chromium.launch({ headless: true }));
    this.idFactory = options.idFactory ?? randomUUID;
    this.clock = options.clock ?? (() => new Date());
  }

  async open(
    workerId: string,
    workstationId: string,
    url: string,
  ): Promise<BrowserSession> {
    await this.options.artifactStore.assertOwnership(workerId, workstationId);
    const policy = normalizeBrowserPolicy(await this.options.policy(workerId));
    await assertBrowserUrlAllowed(url, policy);
    this.browser ??= await this.launch();
    const context = await this.browser.newContext({
      acceptDownloads: true,
      serviceWorkers: "block",
    });
    context.setDefaultTimeout(policy.timeoutMs);
    context.setDefaultNavigationTimeout(policy.timeoutMs);
    await context.route("**/*", async (route) => {
      const requestUrl = route.request().url();
      if (/^(?:about:blank|data:|blob:)/.test(requestUrl)) {
        await route.continue();
        return;
      }
      try {
        await assertBrowserUrlAllowed(requestUrl, policy);
        await route.continue();
      } catch {
        await route.abort("blockedbyclient");
      }
    });
    const page = await context.newPage();
    try {
      await page.goto(url, { waitUntil: "domcontentloaded" });
      const value = Object.freeze({
        id: this.idFactory(),
        workerId,
        workstationId,
        url: page.url(),
        title: await page.title(),
        createdAt: this.clock(),
      });
      this.sessions.set(value.id, { value, context, page, policy });
      return value;
    } catch (error) {
      await context.close();
      throw error;
    }
  }

  async navigate(
    workerId: string,
    sessionId: string,
    url: string,
  ): Promise<BrowserPageContent> {
    const session = this.session(workerId, sessionId);
    await assertBrowserUrlAllowed(url, session.policy);
    await session.page.goto(url, { waitUntil: "domcontentloaded" });
    return this.readPage(workerId, sessionId);
  }

  async click(
    workerId: string,
    sessionId: string,
    selector: string,
  ): Promise<void> {
    await this.session(workerId, sessionId)
      .page.locator(input(selector, "Selector"))
      .click();
  }

  async type(
    workerId: string,
    sessionId: string,
    selector: string,
    value: string,
  ): Promise<void> {
    if (Buffer.byteLength(value) > 100_000)
      throw new BrowserCapabilityError(
        "BROWSER_REQUEST_INVALID",
        "Browser input exceeds the size limit",
      );
    await this.session(workerId, sessionId)
      .page.locator(input(selector, "Selector"))
      .fill(value);
  }

  async readPage(
    workerId: string,
    sessionId: string,
  ): Promise<BrowserPageContent> {
    const session = this.session(workerId, sessionId);
    const text = await session.page.locator("body").innerText();
    if (Buffer.byteLength(text) > session.policy.maxPageBytes)
      throw new BrowserCapabilityError(
        "BROWSER_CONTENT_LIMIT",
        "Browser page content exceeds the configured limit",
      );
    return Object.freeze({
      url: session.page.url(),
      title: await session.page.title(),
      text,
    });
  }

  async download(
    workerId: string,
    sessionId: string,
    selector: string,
  ): Promise<BrowserArtifact> {
    const session = this.session(workerId, sessionId);
    const [download] = await Promise.all([
      session.page.waitForEvent("download"),
      session.page.locator(input(selector, "Selector")).click(),
    ]);
    const stream = await download.createReadStream();
    if (!stream)
      throw new BrowserCapabilityError(
        "BROWSER_NETWORK_FAILURE",
        "Browser download stream is unavailable",
      );
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of stream) {
      const bytes = Buffer.isBuffer(chunk)
        ? chunk
        : Buffer.from(chunk as Uint8Array);
      size += bytes.byteLength;
      if (size > session.policy.maxArtifactBytes) {
        stream.destroy();
        throw new BrowserCapabilityError(
          "BROWSER_ARTIFACT_LIMIT",
          "Browser download exceeds the configured limit",
        );
      }
      chunks.push(bytes);
    }
    const name = fileName(download.suggestedFilename());
    const path = `/workspace/output/${sessionId}-${name}`;
    await this.options.artifactStore.write({
      workerId,
      workstationId: session.value.workstationId,
      path,
      content: Buffer.concat(chunks),
    });
    return Object.freeze({ path, sizeBytes: size, mediaType: mediaType(name) });
  }

  async upload(
    workerId: string,
    sessionId: string,
    selector: string,
    workspacePath: string,
  ): Promise<void> {
    const session = this.session(workerId, sessionId);
    const path = input(workspacePath, "Workspace path");
    const content = await this.options.artifactStore.read({
      workerId,
      workstationId: session.value.workstationId,
      path,
      maxBytes: session.policy.maxArtifactBytes,
    });
    await session.page.locator(input(selector, "Selector")).setInputFiles({
      name: fileName(path.split("/").at(-1) ?? "upload.bin"),
      mimeType: mediaType(path),
      buffer: Buffer.from(content),
    });
  }

  async screenshot(
    workerId: string,
    sessionId: string,
  ): Promise<BrowserArtifact> {
    const session = this.session(workerId, sessionId);
    const content = await session.page.screenshot({
      type: "png",
      fullPage: false,
    });
    if (content.byteLength > session.policy.maxArtifactBytes)
      throw new BrowserCapabilityError(
        "BROWSER_ARTIFACT_LIMIT",
        "Browser screenshot exceeds the configured limit",
      );
    const path = `/workspace/output/${sessionId}-screenshot.png`;
    await this.options.artifactStore.write({
      workerId,
      workstationId: session.value.workstationId,
      path,
      content,
    });
    return Object.freeze({
      path,
      sizeBytes: content.byteLength,
      mediaType: "image/png",
    });
  }

  async close(workerId: string, sessionId: string): Promise<void> {
    const session = this.session(workerId, sessionId);
    this.sessions.delete(sessionId);
    await session.context.close();
  }

  async shutdown(): Promise<void> {
    await Promise.all(
      [...this.sessions.values()].map(({ context }) => context.close()),
    );
    this.sessions.clear();
    await this.browser?.close();
    this.browser = undefined;
  }

  private session(workerId: string, sessionId: string): ActiveSession {
    const session = this.sessions.get(sessionId);
    if (!session)
      throw new BrowserCapabilityError(
        "BROWSER_SESSION_NOT_FOUND",
        "Browser session was not found",
      );
    if (session.value.workerId !== workerId)
      throw new BrowserCapabilityError(
        "BROWSER_SESSION_FORBIDDEN",
        "Browser session belongs to another worker",
      );
    return session;
  }
}
