import type {
  ToolApprovalGate,
  ToolApprovalRequest,
} from "./contracts.js";

const SENSITIVE_TOOLS = new Set([
  "email.send",
  "filesystem.delete",
  "meeting.invite",
  "production.modify",
  "purchase.create",
  "social.publish",
  "social.schedule",
]);

const SENSITIVE_PERMISSIONS = new Set([
  "email.send",
  "filesystem.delete",
  "meeting.invite",
  "production.write",
  "social.publish",
  "spending.authorize",
]);

export function requiresHumanApproval(
  toolName: string,
  permissions: readonly string[],
): boolean {
  return (
    SENSITIVE_TOOLS.has(toolName) ||
    permissions.some((permission) => SENSITIVE_PERMISSIONS.has(permission))
  );
}

export const DEFAULT_TOOL_APPROVAL_GATE: ToolApprovalGate = Object.freeze({
  authorize: async (request: ToolApprovalRequest) =>
    requiresHumanApproval(request.toolName, request.requiredPermissions)
      ? Object.freeze({ allowed: false, code: "APPROVAL_REQUIRED" })
      : Object.freeze({ allowed: true, code: "APPROVAL_NOT_REQUIRED" }),
});
