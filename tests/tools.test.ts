import { InMemoryEventBus, type AnyDomainEvent } from "@1122/events";
import {
  ToolAuditError,
  ToolExecutor,
  ToolNotFoundError,
  ToolPermissionError,
  ToolRegistry,
  ToolRegistryError,
  type ToolAuditRecord,
  type ToolAuditStore,
  type ToolAuthorizer,
  type WorkerTool,
} from "@1122/tools";
import { describe, expect, it, vi } from "vitest";

class MemoryAuditStore implements ToolAuditStore {
  readonly records: ToolAuditRecord[] = [];

  async record(record: ToolAuditRecord): Promise<void> {
    this.records.push(record);
  }
}

const context = () => ({
  workerId: "worker-1",
  taskId: "task-1",
  runId: "run-1",
  signal: new AbortController().signal,
});
const allowAll: ToolAuthorizer = {
  authorize: async () => ({ allowed: true, code: "TEST_ALLOWED" }),
};

function testTool(
  overrides: Partial<WorkerTool> = {},
): WorkerTool<{ value: string }, string> {
  return {
    name: "research.read",
    description: "Read a research source",
    permissions: ["browser.navigate"],
    async execute(input) {
      return { output: input.value.toUpperCase() };
    },
    ...overrides,
  } as WorkerTool<{ value: string }, string>;
}

describe("ToolRegistry and ToolExecutor", () => {
  it("validates unique tools and exposes immutable sorted descriptors", () => {
    const registry = new ToolRegistry();
    const permissions = ["browser.navigate"];
    registry.register(testTool({ name: "research.read", permissions }));
    permissions.push("shell.execute");
    registry.register(testTool({ name: "analytics.read" }));

    expect(registry.list().map(({ name }) => name)).toEqual([
      "analytics.read",
      "research.read",
    ]);
    expect(Object.isFrozen(registry.list())).toBe(true);
    expect(registry.list()[0]).not.toHaveProperty("execute");
    expect(registry.resolve("research.read").permissions).toEqual([
      "browser.navigate",
    ]);
    expect(() => registry.register(testTool())).toThrowError(ToolRegistryError);
    expect(() =>
      registry.register(testTool({ permissions: ["invalid"] })),
    ).toThrowError(ToolRegistryError);
  });

  it("executes a tool with typed events and a redacted success audit", async () => {
    const registry = new ToolRegistry();
    registry.register(testTool());
    const audit = new MemoryAuditStore();
    const bus = new InMemoryEventBus();
    const events: AnyDomainEvent[] = [];
    bus.subscribeAll((event) => {
      events.push(event);
    });

    const result = await new ToolExecutor(
      registry,
      allowAll,
      audit,
      bus,
    ).execute<string>("research.read", { value: "verified" }, context());
    expect(result.output).toBe("VERIFIED");
    expect(events.map(({ type }) => type)).toEqual([
      "agent.tool.started",
      "agent.tool.completed",
    ]);
    expect(events[0]?.data).toMatchObject({
      toolName: "research.read",
      workerId: "worker-1",
      taskId: "task-1",
      runId: "run-1",
    });
    expect(audit.records).toHaveLength(1);
    expect(audit.records[0]).toMatchObject({
      toolName: "research.read",
      result: "success",
    });
    expect(JSON.stringify(audit.records)).not.toContain("verified");
  });

  it("audits failures and unknown-tool attempts without recording secrets", async () => {
    const registry = new ToolRegistry();
    registry.register(
      testTool({
        async execute() {
          throw new TypeError("secret-token-must-not-be-logged");
        },
      }),
    );
    const audit = new MemoryAuditStore();
    const executor = new ToolExecutor(
      registry,
      allowAll,
      audit,
      new InMemoryEventBus(),
    );

    await expect(
      executor.execute(
        "research.read",
        { token: "secret-input-must-not-be-logged" },
        context(),
      ),
    ).rejects.toBeInstanceOf(TypeError);
    await expect(
      executor.execute("missing.tool", {}, context()),
    ).rejects.toBeInstanceOf(ToolNotFoundError);
    expect(audit.records.map(({ result }) => result)).toEqual([
      "failure",
      "denied",
    ]);
    expect(audit.records[0]?.errorClass).toBe("TypeError");
    expect(JSON.stringify(audit.records)).not.toContain("secret");
  });

  it("does not execute an aborted call and fails closed when auditing fails", async () => {
    const execute = vi.fn(async () => ({ output: "unused" }));
    const registry = new ToolRegistry();
    registry.register(testTool({ execute }));
    const controller = new AbortController();
    controller.abort();
    const audit = new MemoryAuditStore();
    const executor = new ToolExecutor(
      registry,
      allowAll,
      audit,
      new InMemoryEventBus(),
    );
    await expect(
      executor.execute(
        "research.read",
        {},
        { ...context(), signal: controller.signal },
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(execute).not.toHaveBeenCalled();
    expect(audit.records[0]?.result).toBe("failure");

    const unavailableAudit: ToolAuditStore = {
      record: async () => {
        throw new Error("database unavailable");
      },
    };
    await expect(
      new ToolExecutor(
        registry,
        allowAll,
        unavailableAudit,
        new InMemoryEventBus(),
      ).execute("research.read", { value: "ok" }, context()),
    ).rejects.toBeInstanceOf(ToolAuditError);
  });

  it("audits denied authorization without invoking the adapter", async () => {
    const execute = vi.fn(async () => ({ output: "forbidden" }));
    const registry = new ToolRegistry();
    registry.register(testTool({ execute }));
    const audit = new MemoryAuditStore();
    const events: AnyDomainEvent[] = [];
    const bus = new InMemoryEventBus();
    bus.subscribeAll((event) => {
      events.push(event);
    });
    const deny: ToolAuthorizer = {
      authorize: async () => ({
        allowed: false,
        code: "PRINCIPAL_DENY_DEFAULT",
      }),
    };

    await expect(
      new ToolExecutor(registry, deny, audit, bus).execute(
        "research.read",
        {},
        context(),
      ),
    ).rejects.toBeInstanceOf(ToolPermissionError);
    expect(execute).not.toHaveBeenCalled();
    expect(audit.records[0]).toMatchObject({
      result: "denied",
      denialCode: "PRINCIPAL_DENY_DEFAULT",
    });
    expect(events).toEqual([]);
  });

  it("denies sensitive tools by default even when permission is allowed", async () => {
    const execute = vi.fn(async () => ({ output: "published" }));
    const registry = new ToolRegistry();
    registry.register(testTool({
      name: "social.publish",
      permissions: ["social.publish"],
      execute,
    }));
    const audit = new MemoryAuditStore();
    await expect(
      new ToolExecutor(
        registry,
        allowAll,
        audit,
        new InMemoryEventBus(),
      ).execute("social.publish", {}, context()),
    ).rejects.toMatchObject({ code: "APPROVAL_REQUIRED" });
    expect(execute).not.toHaveBeenCalled();
    expect(audit.records).toEqual([
      expect.objectContaining({
        result: "denied",
        denialCode: "APPROVAL_REQUIRED",
      }),
    ]);
  });
});
