import type { ToolContext, ToolDescriptor, WorkerTool } from "./contracts.js";
import { ToolNotFoundError, ToolRegistryError } from "./errors.js";

const TOOL_NAME = /^[a-z][a-z0-9]*(?:[-_.][a-z0-9]+)*$/;
const PERMISSION = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)+$/;

function descriptor(tool: WorkerTool): ToolDescriptor {
  return Object.freeze({
    name: tool.name,
    description: tool.description,
    permissions: Object.freeze([...tool.permissions]),
  });
}

export class ToolRegistry {
  private readonly tools = new Map<string, WorkerTool>();

  register(tool: WorkerTool): void {
    if (!TOOL_NAME.test(tool.name) || tool.name.length > 100)
      throw new ToolRegistryError("Tool name is invalid");
    if (!tool.description.trim() || tool.description.length > 1_000)
      throw new ToolRegistryError("Tool description is invalid");
    if (
      typeof tool.execute !== "function" ||
      tool.permissions.length === 0 ||
      tool.permissions.some((permission) => !PERMISSION.test(permission)) ||
      new Set(tool.permissions).size !== tool.permissions.length
    )
      throw new ToolRegistryError("Tool permissions are invalid");
    if (this.tools.has(tool.name))
      throw new ToolRegistryError(`Tool ${tool.name} is already registered`);
    const registered: WorkerTool = Object.freeze({
      name: tool.name,
      description: tool.description,
      permissions: Object.freeze([...tool.permissions]),
      execute: (input: unknown, context: ToolContext) =>
        tool.execute(input, context),
    });
    this.tools.set(tool.name, registered);
  }

  resolve(name: string): WorkerTool {
    const tool = this.tools.get(name);
    if (!tool) throw new ToolNotFoundError(name);
    return tool;
  }

  list(): readonly ToolDescriptor[] {
    return Object.freeze(
      [...this.tools.values()]
        .map(descriptor)
        .sort((left, right) => left.name.localeCompare(right.name)),
    );
  }
}
