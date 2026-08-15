import {
  createDomainEvent,
  InMemoryEventBus,
  type AnyDomainEvent,
} from "@1122/events";
import { describe, expect, it } from "vitest";

function progressEvent(progress: number): AnyDomainEvent {
  return createDomainEvent({
    type: "task.progress",
    subject: { kind: "task", id: "task-1" },
    correlation: { workerId: "worker-1", taskId: "task-1" },
    data: { taskId: "task-1", workerId: "worker-1", progress },
  });
}

describe("typed internal event architecture", () => {
  it("creates immutable versioned envelopes without sharing mutable input", () => {
    const data = { taskId: "task-1", workerId: "worker-1", progress: 25 };
    const event = createDomainEvent({
      id: "event-1",
      sequence: "42",
      type: "task.progress",
      occurredAt: new Date("2026-08-15T00:00:00.000Z"),
      subject: { kind: "task", id: "task-1" },
      data,
    });

    data.progress = 99;
    expect(event).toMatchObject({
      id: "event-1",
      sequence: "42",
      type: "task.progress",
      schemaVersion: 1,
      data: { progress: 25 },
    });
    expect(Object.isFrozen(event)).toBe(true);
    expect(Object.isFrozen(event.data)).toBe(true);
    expect(Object.isFrozen(event.subject)).toBe(true);
  });

  it("delivers concurrent publications in publish order", async () => {
    const bus = new InMemoryEventBus();
    const delivered: number[] = [];
    bus.subscribe("task.progress", async (event) => {
      await Promise.resolve();
      delivered.push(event.data.progress);
    });

    await Promise.all([
      bus.publish(progressEvent(10)),
      bus.publish(progressEvent(20)),
      bus.publish(progressEvent(30)),
    ]);
    expect(delivered).toEqual([10, 20, 30]);
  });

  it("routes only matching event types and supports idempotent unsubscribe", async () => {
    const bus = new InMemoryEventBus();
    const delivered: string[] = [];
    const unsubscribe = bus.subscribe("worker.ready", (event) => {
      delivered.push(event.type);
    });

    await bus.publish(progressEvent(10));
    await bus.publish(
      createDomainEvent({
        type: "worker.ready",
        subject: { kind: "worker", id: "worker-1" },
        data: {
          workerId: "worker-1",
          from: "provisioning",
          to: "ready",
        },
      }),
    );
    unsubscribe();
    unsubscribe();
    await bus.publish(
      createDomainEvent({
        type: "worker.ready",
        subject: { kind: "worker", id: "worker-1" },
        data: { workerId: "worker-1", from: "paused", to: "ready" },
      }),
    );
    expect(delivered).toEqual(["worker.ready"]);
  });

  it("isolates a failed subscriber and reports the failure safely", async () => {
    const failures: Array<{ error: unknown; event: AnyDomainEvent }> = [];
    const bus = new InMemoryEventBus((error, event) => {
      failures.push({ error, event });
    });
    const delivered: number[] = [];
    bus.subscribe("task.progress", () => {
      throw new Error("subscriber failed");
    });
    bus.subscribe("task.progress", (event) => {
      delivered.push(event.data.progress);
    });
    const event = progressEvent(50);

    await expect(bus.publish(event)).resolves.toBeUndefined();
    expect(delivered).toEqual([50]);
    expect(failures).toHaveLength(1);
    expect(failures[0]?.event).toBe(event);
  });

  it("supports transport adapters that subscribe to every event type", async () => {
    const bus = new InMemoryEventBus();
    const delivered: string[] = [];
    const unsubscribe = bus.subscribeAll((event) => {
      delivered.push(event.type);
    });
    await bus.publish(progressEvent(75));
    unsubscribe();
    await bus.publish(progressEvent(100));
    expect(delivered).toEqual(["task.progress"]);
  });
});
