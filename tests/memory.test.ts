import {
  MemoryValidationError,
  normalizeCreateMemoryInput,
  normalizeRetrieveMemoryInput,
} from "@1122/memory";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

describe("memory validation", () => {
  it("normalizes bounded memory and retrieval inputs", () => {
    const workerId = randomUUID();
    expect(normalizeCreateMemoryInput({
      workerId,
      class: "semantic",
      source: "  campaign-analysis  ",
      content: "  Education audiences prefer cited AI examples.  ",
      tags: ["AI", "education"],
      metadata: { version: 1 },
    })).toMatchObject({
      source: "campaign-analysis",
      content: "Education audiences prefer cited AI examples.",
      importance: 0.5,
      tags: ["ai", "education"],
    });
    expect(normalizeRetrieveMemoryInput({
      workerId,
      query: "  AI education  ",
      classes: ["semantic"],
      limit: 5,
    })).toMatchObject({
      query: "AI education",
      classes: ["semantic"],
      limit: 5,
    });
  });

  it("rejects unbounded, invalid, and retrieve-all requests", () => {
    const workerId = randomUUID();
    expect(() => normalizeRetrieveMemoryInput({ workerId })).toThrowError(
      MemoryValidationError,
    );
    expect(() => normalizeCreateMemoryInput({
      workerId,
      class: "semantic",
      source: "source",
      content: "content",
      importance: Number.NaN,
    })).toThrowError(MemoryValidationError);
    expect(() => normalizeCreateMemoryInput({
      workerId,
      class: "semantic",
      source: "source",
      content: "content",
      tags: ["duplicate", "duplicate"],
    })).toThrowError(MemoryValidationError);
    expect(() => normalizeCreateMemoryInput({
      workerId,
      class: "semantic",
      source: "source",
      content: "content",
      metadata: [] as unknown as Record<string, never>,
    })).toThrowError(MemoryValidationError);
  });
});
