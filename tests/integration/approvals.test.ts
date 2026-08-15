import {
  ApprovalNotExpiredError,
  ApprovalService,
  InvalidApprovalStateError,
  PostgresApprovalRepository,
  PostgresToolApprovalGate,
} from "@1122/approvals";
import {
  PostgresPermissionPolicyRepository,
  PostgresToolAuthorizer,
} from "@1122/auth";
import {
  initializeDatabase,
  migrateDatabase,
  seedSystemData,
  type DatabaseConfig,
} from "@1122/database";
import { InMemoryEventBus, type AnyDomainEvent } from "@1122/events";
import {
  PostgresTaskRepository,
  TaskApprovalPendingError,
  TaskService,
} from "@1122/task-core";
import {
  ToolExecutor,
  ToolRegistry,
  type ToolAuditRecord,
  type ToolAuditStore,
} from "@1122/tools";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { startTestPostgres, stopTestPostgres } from "../support/postgres.js";

class MemoryAuditStore implements ToolAuditStore {
  readonly records: ToolAuditRecord[] = [];

  async record(record: ToolAuditRecord): Promise<void> {
    this.records.push(record);
  }
}

describe("human approval gates with PostgreSQL", () => {
  let containerName: string | undefined;
  let dataSource: DataSource;
  let workerId: string;
  let taskService: TaskService;
  let approvalService: ApprovalService;
  let bus: InMemoryEventBus;
  let events: AnyDomainEvent[];

  beforeAll(async () => {
    const postgres = await startTestPostgres();
    containerName = postgres.containerName;
    const config: DatabaseConfig = { url: postgres.connectionString, poolSize: 8 };
    dataSource = await initializeDatabase(config);
    await migrateDatabase(dataSource);
    const { digitalMarketingDomainId } = await seedSystemData(dataSource);
    const workers = (await dataSource.query(
      `INSERT INTO workers (
         slug, name, role, domain_id, runtime_profile_id, status
       ) VALUES ('approval-worker', 'Approval Worker', 'Agent', $1, 'test', 'working')
       RETURNING id`,
      [digitalMarketingDomainId],
    )) as Array<{ id: string }>;
    workerId = workers[0]?.id ?? "";
    if (!workerId) throw new Error("approval worker was not created");
    const tools = (await dataSource.query(
      `INSERT INTO tools (
         slug, name, description, version, permissions, input_schema
       ) VALUES (
         'social.publish', 'Social Publish', 'Publish content', 1,
         $1::jsonb, '{}'::jsonb
       ) RETURNING id`,
      [JSON.stringify(["social.publish"])],
    )) as Array<{ id: string }>;
    const toolId = tools[0]?.id;
    if (!toolId) throw new Error("approval tool was not created");
    await dataSource.query(
      `INSERT INTO worker_tools (worker_id, tool_id, permissions)
       VALUES ($1, $2, $3::jsonb)`,
      [workerId, toolId, JSON.stringify(["social.publish"])],
    );
    const policies = new PostgresPermissionPolicyRepository(dataSource);
    await policies.set("platform", undefined, "social.publish", "allow");
    await policies.set("worker", workerId, "social.publish", "allow");
  }, 120_000);

  beforeEach(async () => {
    await dataSource.query("DELETE FROM approval_requests");
    await dataSource.query("DELETE FROM worker_events WHERE task_id IS NOT NULL");
    await dataSource.query("DELETE FROM task_plan_steps");
    await dataSource.query("DELETE FROM task_plans");
    await dataSource.query("DELETE FROM task_runs");
    await dataSource.query("DELETE FROM tasks");
    bus = new InMemoryEventBus();
    events = [];
    bus.subscribeAll((event) => {
      events.push(event);
    });
    taskService = new TaskService(new PostgresTaskRepository(dataSource), bus);
    approvalService = new ApprovalService(
      new PostgresApprovalRepository(dataSource),
      bus,
    );
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
    await stopTestPostgres(containerName);
  });

  async function runningTask() {
    const task = await taskService.queue({
      workerId,
      title: "Publish campaign",
      objective: "Publish externally after approval",
    });
    const claim = await taskService.claim(task.id, {
      runtimeProvider: "test",
      runtimeProfileVersion: "v1",
    });
    await taskService.run(task.id, claim.run.id);
    return { task, run: claim.run };
  }

  function executor(execute: () => Promise<{ output: string }>, audit: ToolAuditStore) {
    const registry = new ToolRegistry();
    registry.register({
      name: "social.publish",
      description: "Publish approved social content",
      permissions: ["social.publish"],
      execute,
    });
    return new ToolExecutor(
      registry,
      new PostgresToolAuthorizer(dataSource),
      audit,
      bus,
      new PostgresToolApprovalGate(dataSource),
    );
  }

  it("pauses for approval, resumes on approval, and consumes it exactly once", async () => {
    const { task, run } = await runningTask();
    const execute = vi.fn(async () => ({ output: "published" }));
    const audit = new MemoryAuditStore();
    const tools = executor(execute, audit);
    const context = {
      workerId,
      taskId: task.id,
      runId: run.id,
      signal: new AbortController().signal,
    };
    await expect(
      tools.execute("social.publish", {}, context),
    ).rejects.toMatchObject({ code: "APPROVAL_REQUIRED" });

    const approval = await approvalService.request({
      workerId,
      taskId: task.id,
      runId: run.id,
      action: "social.publish",
      resourceType: "post",
      resourceId: "campaign-1",
      reason: "Publish the reviewed campaign",
      requestSummary: { channel: "linkedin", postVersion: 3 },
    });
    expect(approval).toMatchObject({ status: "approval_required" });
    await expect(approvalService.listPending(workerId)).resolves.toEqual([
      approval,
    ]);
    const states = (await dataSource.query(
      `SELECT t.status AS task_status, r.status AS run_status
       FROM tasks t JOIN task_runs r ON r.task_id = t.id
       WHERE t.id = $1 AND r.id = $2`,
      [task.id, run.id],
    )) as Array<{ task_status: string; run_status: string }>;
    expect(states).toEqual([{ task_status: "waiting", run_status: "waiting" }]);
    await expect(
      taskService.resume(task.id, run.id),
    ).rejects.toBeInstanceOf(TaskApprovalPendingError);

    const approved = await approvalService.approve(approval.id, {
      operatorId: "operator-1122",
      note: "Copy and destination reviewed",
    });
    expect(approved).toMatchObject({
      status: "approved",
      resolvedBy: "operator-1122",
    });
    await expect(approvalService.listPending(workerId)).resolves.toEqual([]);
    await expect(
      tools.execute("social.publish", {}, {
        ...context,
        approvalId: approval.id,
      }),
    ).resolves.toEqual({ output: "published" });
    expect(execute).toHaveBeenCalledTimes(1);
    await expect(
      tools.execute("social.publish", {}, {
        ...context,
        approvalId: approval.id,
      }),
    ).rejects.toMatchObject({ code: "APPROVAL_INVALID_OR_CONSUMED" });
    expect(execute).toHaveBeenCalledTimes(1);
    expect((await approvalService.get(approval.id)).consumedAt).toBeInstanceOf(Date);
    expect(audit.records.map(({ result }) => result)).toEqual([
      "denied",
      "success",
      "denied",
    ]);
    expect(events.map(({ type }) => type)).toContain("approval.required");
    expect(events.map(({ type }) => type)).toContain("approval.approved");
    expect(events.map(({ type }) => type)).toContain("task.waiting");
    expect(events.map(({ type }) => type)).toContain("task.resumed");
  });

  it("treats rejection and expiration as resolved denials and resumes the run", async () => {
    const { task, run } = await runningTask();
    const first = await approvalService.request({
      workerId,
      taskId: task.id,
      runId: run.id,
      action: "social.publish",
      resourceType: "post",
      reason: "First proposal",
    });
    const rejected = await approvalService.reject(first.id, {
      operatorId: "reviewer-1",
      note: "Revise the claim",
    });
    expect(rejected.status).toBe("rejected");

    const expiresAt = new Date(Date.now() + 10_000);
    const second = await approvalService.request({
      workerId,
      taskId: task.id,
      runId: run.id,
      action: "social.publish",
      resourceType: "post",
      reason: "Second proposal",
      expiresAt,
    });
    await expect(
      approvalService.expire(second.id, new Date(expiresAt.getTime() - 1)),
    ).rejects.toBeInstanceOf(ApprovalNotExpiredError);
    const expired = await approvalService.approve(
      second.id,
      { operatorId: "late-reviewer" },
      new Date(expiresAt.getTime() + 1),
    );
    expect(expired.status).toBe("expired");
    const states = (await dataSource.query(
      `SELECT t.status AS task_status, r.status AS run_status
       FROM tasks t JOIN task_runs r ON r.task_id = t.id
       WHERE t.id = $1 AND r.id = $2`,
      [task.id, run.id],
    )) as Array<{ task_status: string; run_status: string }>;
    expect(states).toEqual([{ task_status: "running", run_status: "running" }]);
    expect(events.map(({ type }) => type)).toContain("approval.rejected");
    expect(events.map(({ type }) => type)).toContain("approval.expired");
  });

  it("serializes decisions and rejects a pending request when its task terminates", async () => {
    const { task, run } = await runningTask();
    const approval = await approvalService.request({
      workerId,
      taskId: task.id,
      runId: run.id,
      action: "social.publish",
      resourceType: "post",
      reason: "Concurrent review",
    });
    const resolutions = await Promise.allSettled([
      approvalService.approve(approval.id, { operatorId: "operator-a" }),
      approvalService.reject(approval.id, { operatorId: "operator-b" }),
    ]);
    expect(resolutions.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect(resolutions.find(({ status }) => status === "rejected")).toMatchObject({
      status: "rejected",
      reason: expect.any(InvalidApprovalStateError),
    });

    const pending = await approvalService.request({
      workerId,
      taskId: task.id,
      runId: run.id,
      action: "social.publish",
      resourceType: "post",
      reason: "Cancel before decision",
    });
    await taskService.cancel(task.id);
    await expect(approvalService.get(pending.id)).resolves.toMatchObject({
      status: "rejected",
      resolvedBy: "system:task-lifecycle",
    });
    await expect(
      approvalService.approve(pending.id, { operatorId: "too-late" }),
    ).rejects.toBeInstanceOf(InvalidApprovalStateError);
  });
});
