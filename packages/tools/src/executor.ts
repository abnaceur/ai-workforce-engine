import { randomUUID } from "node:crypto";

import { createDomainEvent, type EventBus } from "@1122/events";

import { DEFAULT_TOOL_APPROVAL_GATE } from "./approval.js";
import type {
  ToolApprovalGate,
  ToolAuditRecord,
  ToolAuditStore,
  ToolAuthorizer,
  ToolContext,
  ToolResult,
} from "./contracts.js";
import {
  ToolAuditError,
  ToolNotFoundError,
  ToolPermissionError,
  ToolResultError,
} from "./errors.js";
import type { ToolRegistry } from "./registry.js";

function errorClass(error: unknown): string {
  if (error instanceof Error && error.name) return error.name.slice(0, 100);
  return "UnknownError";
}

export class ToolExecutor {
  constructor(
    private readonly registry: ToolRegistry,
    private readonly authorizer: ToolAuthorizer,
    private readonly audit: ToolAuditStore,
    private readonly events: EventBus,
    private readonly approvalGate: ToolApprovalGate = DEFAULT_TOOL_APPROVAL_GATE,
  ) {}

  async execute<Output = unknown>(
    toolName: string,
    input: unknown,
    context: ToolContext,
  ): Promise<ToolResult<Output>> {
    const toolCallId = randomUUID();
    const startedAt = performance.now();
    const correlation = {
      workerId: context.workerId,
      taskId: context.taskId,
      runId: context.runId,
    } as const;
    let tool;
    try {
      tool = this.registry.resolve(toolName);
    } catch (error) {
      if (!(error instanceof ToolNotFoundError)) throw error;
      try {
        await this.audit.record({
          toolCallId,
          ...correlation,
          toolName,
          result: "denied",
          durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
          errorClass: error.name,
          denialCode: "TOOL_NOT_REGISTERED",
        });
      } catch (auditError) {
        throw new ToolAuditError(auditError);
      }
      throw error;
    }
    let decision;
    try {
      decision = await this.authorizer.authorize({
        toolName,
        requiredPermissions: tool.permissions,
        context,
      });
    } catch (error) {
      await this.recordDenied(
        toolCallId,
        correlation,
        toolName,
        startedAt,
        errorClass(error),
        "AUTHORIZATION_ERROR",
      );
      throw error;
    }
    if (!decision.allowed) {
      const error = new ToolPermissionError(decision.code);
      await this.recordDenied(
        toolCallId,
        correlation,
        toolName,
        startedAt,
        error.name,
        decision.code,
      );
      throw error;
    }
    let approval;
    try {
      approval = await this.approvalGate.authorize({
        toolName,
        requiredPermissions: tool.permissions,
        context,
      });
    } catch (error) {
      await this.recordDenied(
        toolCallId,
        correlation,
        toolName,
        startedAt,
        errorClass(error),
        "APPROVAL_CHECK_ERROR",
      );
      throw error;
    }
    if (!approval.allowed) {
      const error = new ToolPermissionError(approval.code);
      await this.recordDenied(
        toolCallId,
        correlation,
        toolName,
        startedAt,
        error.name,
        approval.code,
      );
      throw error;
    }
    await this.events.publish(
      createDomainEvent({
        type: "agent.tool.started",
        subject: { kind: "task", id: context.taskId },
        correlation,
        data: { ...correlation, toolName, toolCallId },
      }),
    );

    let result: ToolResult<unknown> | undefined;
    let executionError: unknown;
    try {
      if (context.signal.aborted)
        throw new DOMException("Tool execution aborted", "AbortError");
      const candidate = await tool.execute(input, context);
      if (
        typeof candidate !== "object" ||
        candidate === null ||
        !("output" in candidate)
      )
        throw new ToolResultError(toolName);
      result = candidate;
    } catch (error) {
      executionError = error;
    }

    const auditRecord: ToolAuditRecord = {
      toolCallId,
      ...correlation,
      toolName,
      result: executionError === undefined ? "success" : "failure",
      durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
      ...(executionError === undefined
        ? {}
        : { errorClass: errorClass(executionError) }),
    };
    try {
      await this.audit.record(auditRecord);
    } catch (auditError) {
      await this.publishCompleted(correlation, toolName, toolCallId, false);
      throw new ToolAuditError(auditError);
    }

    await this.publishCompleted(
      correlation,
      toolName,
      toolCallId,
      executionError === undefined,
    );
    if (executionError !== undefined) throw executionError;
    return result as ToolResult<Output>;
  }

  private publishCompleted(
    correlation: Readonly<{
      workerId: string;
      taskId: string;
      runId: string;
    }>,
    toolName: string,
    toolCallId: string,
    success: boolean,
  ): Promise<void> {
    return this.events.publish(
      createDomainEvent({
        type: "agent.tool.completed",
        subject: { kind: "task", id: correlation.taskId },
        correlation,
        data: { ...correlation, toolName, toolCallId, success },
      }),
    );
  }

  private async recordDenied(
    toolCallId: string,
    correlation: Readonly<{
      workerId: string;
      taskId: string;
      runId: string;
    }>,
    toolName: string,
    startedAt: number,
    deniedErrorClass: string,
    denialCode: string,
  ): Promise<void> {
    try {
      await this.audit.record({
        toolCallId,
        ...correlation,
        toolName,
        result: "denied",
        durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
        errorClass: deniedErrorClass,
        denialCode,
      });
    } catch (auditError) {
      throw new ToolAuditError(auditError);
    }
  }
}
