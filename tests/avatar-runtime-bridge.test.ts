import { AvatarRuntimeBridge, type AvatarCommandSink } from "@1122/avatar-core";
import type { AvatarCommand } from "@1122/avatar-protocol";
import { createDomainEvent, type AnyDomainEvent } from "@1122/events";
import { describe, expect, it } from "vitest";

function event(
  type: AnyDomainEvent["type"],
  workerId: string,
  sequence: string,
  id = `event-${sequence}`,
): AnyDomainEvent {
  const common = {
    id,
    sequence,
    subject: { kind: "worker" as const, id: workerId },
  };
  switch (type) {
    case "agent.thinking":
      return createDomainEvent({
        ...common,
        type,
        data: { workerId, taskId: "task", runId: "run" },
      });
    case "tool.presentation":
      return createDomainEvent({
        ...common,
        type,
        subject: { kind: "task", id: "task" },
        data: {
          workerId,
          taskId: "task",
          runId: "run",
          presentationId: "deck",
        },
      });
    case "speech.started":
    case "speech.completed":
    case "speech.cancelled":
      return createDomainEvent({
        ...common,
        type,
        subject: { kind: "speech", id: "speech" },
        data: { workerId, speechId: "speech" },
      }) as AnyDomainEvent;
    case "meeting.joined":
      return createDomainEvent({
        ...common,
        type,
        subject: { kind: "meeting", id: "meeting" },
        data: { workerId, meetingId: "meeting" },
      });
    case "task.completed":
      return createDomainEvent({
        ...common,
        type,
        subject: { kind: "task", id: "task" },
        data: { workerId, taskId: "task", runId: "run" },
      });
    case "worker.offline":
      return createDomainEvent({
        ...common,
        type,
        data: { workerId, from: "idle", to: "offline" },
      });
    default:
      throw new Error(`Unsupported test event ${type}`);
  }
}

describe("avatar runtime event bridge", () => {
  it("maps ordered worker events to protocol commands without cross-worker leakage", async () => {
    const commands: AvatarCommand[] = [];
    const sink: AvatarCommandSink = {
      dispatch: (command) => {
        commands.push(command);
      },
    };
    const bridge = new AvatarRuntimeBridge("worker-1", "research-avatar", sink);
    await expect(
      bridge.handle(event("agent.thinking", "worker-2", "1")),
    ).resolves.toBe(false);
    const thinking = event("agent.thinking", "worker-1", "2");
    await expect(bridge.handle(thinking)).resolves.toBe(true);
    await expect(bridge.handle(thinking)).resolves.toBe(false);
    await expect(
      bridge.handle(event("agent.thinking", "worker-1", "1")),
    ).resolves.toBe(false);
    await bridge.handle(event("meeting.joined", "worker-1", "3"));
    await bridge.handle(event("task.completed", "worker-1", "4"));
    await bridge.handle(event("worker.offline", "worker-1", "5"));
    expect(commands).toEqual([
      {
        type: "avatar.command",
        avatarId: "research-avatar",
        command: { state: "thinking", expression: "focused" },
      },
      {
        type: "avatar.command",
        avatarId: "research-avatar",
        command: {
          state: "listening",
          expression: "listening",
          camera: "meeting",
        },
      },
      {
        type: "avatar.command",
        avatarId: "research-avatar",
        command: { state: "idle", expression: "positive", gesture: "success" },
      },
      {
        type: "avatar.command",
        avatarId: "research-avatar",
        command: { state: "exiting", expression: "neutral" },
      },
    ]);
  });
  it("holds speech state and restores the latest underlying operating state", async () => {
    const commands: AvatarCommand[] = [];
    const bridge = new AvatarRuntimeBridge("worker-1", "mounir", {
      dispatch: (command) => {
        commands.push(command);
      },
    });
    await bridge.handle(event("agent.thinking", "worker-1", "1"));
    await bridge.handle(event("speech.started", "worker-1", "2"));
    await bridge.handle(event("tool.presentation", "worker-1", "3"));
    expect(commands.at(-1)?.command.state).toBe("speaking");
    const mismatched = {
      ...event("speech.completed", "worker-1", "4", "wrong-completion"),
      data: { workerId: "worker-1", speechId: "other" },
    } as AnyDomainEvent;
    await expect(bridge.handle(mismatched)).resolves.toBe(false);
    expect(commands.at(-1)?.command.state).toBe("speaking");
    await expect(
      bridge.handle(event("speech.completed", "worker-1", "5")),
    ).resolves.toBe(true);
    expect(commands.at(-1)?.command.state).toBe("presenting");
    expect(commands.at(-1)?.command).toMatchObject({
      expression: "focused",
      gesture: "present",
    });
    expect(commands.map(({ command }) => command.state)).toEqual([
      "thinking",
      "speaking",
      "presenting",
    ]);
  });
  it("rejects malformed sequence metadata", async () => {
    const commands: AvatarCommand[] = [];
    const bridge = new AvatarRuntimeBridge("worker-1", "mounir", {
      dispatch: (command) => {
        commands.push(command);
      },
    });
    const malformed = {
      ...event("agent.thinking", "worker-1", "1"),
      sequence: "1 OR 1=1",
    } as AnyDomainEvent;
    await expect(bridge.handle(malformed)).resolves.toBe(false);
    expect(commands).toEqual([]);
  });
  it("leaves speaking state when speech is cancelled", async () => {
    const commands: AvatarCommand[] = [];
    const bridge = new AvatarRuntimeBridge("worker-1", "mounir", {
      dispatch: (command) => {
        commands.push(command);
      },
    });
    await bridge.handle(event("agent.thinking", "worker-1", "1"));
    await bridge.handle(event("speech.started", "worker-1", "2"));
    await bridge.handle(event("speech.cancelled", "worker-1", "3"));
    expect(commands.map(({ command }) => command.state)).toEqual([
      "thinking",
      "speaking",
      "thinking",
    ]);
  });
});
