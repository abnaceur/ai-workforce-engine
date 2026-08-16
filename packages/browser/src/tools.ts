import type { ToolContext, ToolResult, WorkerTool } from "@1122/tools";

import type { PlaywrightBrowserCapability } from "./capability.js";
import { BrowserCapabilityError } from "./errors.js";

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new BrowserCapabilityError(
      "BROWSER_REQUEST_INVALID",
      "Browser tool input is invalid",
    );
  return value as Record<string, unknown>;
}

function string(value: Record<string, unknown>, key: string): string {
  const result = value[key];
  if (typeof result !== "string")
    throw new BrowserCapabilityError(
      "BROWSER_REQUEST_INVALID",
      `Browser ${key} is invalid`,
    );
  return result;
}

function session(value: unknown): { readonly sessionId: string } {
  const input = record(value);
  return { sessionId: string(input, "sessionId") };
}

function tool(
  name: string,
  description: string,
  permission: string,
  execute: (input: unknown, context: ToolContext) => Promise<ToolResult>,
): WorkerTool {
  return { name, description, permissions: [permission], execute };
}

export function createBrowserTools(
  browser: PlaywrightBrowserCapability,
): readonly WorkerTool[] {
  return Object.freeze([
    tool(
      "browser.open",
      "Open an allowlisted URL in a worker-owned browser session",
      "browser.navigate",
      async (value, context) => {
        const input = record(value);
        const output = await browser.open(
          context.workerId,
          string(input, "workstationId"),
          string(input, "url"),
        );
        return { output, metadata: { sessionId: output.id } };
      },
    ),
    tool(
      "browser.navigate",
      "Navigate an existing browser session to an allowlisted URL",
      "browser.navigate",
      async (value, context) => {
        const input = record(value);
        return {
          output: await browser.navigate(
            context.workerId,
            string(input, "sessionId"),
            string(input, "url"),
          ),
        };
      },
    ),
    tool(
      "browser.click",
      "Click an element in an existing browser session",
      "browser.interact",
      async (value, context) => {
        const input = record(value);
        await browser.click(
          context.workerId,
          string(input, "sessionId"),
          string(input, "selector"),
        );
        return { output: { clicked: true } };
      },
    ),
    tool(
      "browser.type",
      "Enter bounded text into an element in an existing browser session",
      "browser.interact",
      async (value, context) => {
        const input = record(value);
        await browser.type(
          context.workerId,
          string(input, "sessionId"),
          string(input, "selector"),
          string(input, "value"),
        );
        return { output: { entered: true } };
      },
    ),
    tool(
      "browser.read",
      "Read bounded visible page text from a browser session",
      "browser.read",
      async (value, context) => ({
        output: await browser.readPage(
          context.workerId,
          session(value).sessionId,
        ),
      }),
    ),
    tool(
      "browser.download",
      "Download an artifact into the worker workspace",
      "browser.download",
      async (value, context) => {
        const input = record(value);
        return {
          output: await browser.download(
            context.workerId,
            string(input, "sessionId"),
            string(input, "selector"),
          ),
        };
      },
    ),
    tool(
      "browser.upload",
      "Upload an approved worker workspace artifact",
      "browser.upload",
      async (value, context) => {
        const input = record(value);
        await browser.upload(
          context.workerId,
          string(input, "sessionId"),
          string(input, "selector"),
          string(input, "workspacePath"),
        );
        return { output: { uploaded: true } };
      },
    ),
    tool(
      "browser.screenshot",
      "Capture the browser viewport into the worker workspace",
      "browser.screenshot",
      async (value, context) => ({
        output: await browser.screenshot(
          context.workerId,
          session(value).sessionId,
        ),
      }),
    ),
    tool(
      "browser.close",
      "Close a worker-owned browser session",
      "browser.navigate",
      async (value, context) => {
        await browser.close(context.workerId, session(value).sessionId);
        return { output: { closed: true } };
      },
    ),
  ]);
}
