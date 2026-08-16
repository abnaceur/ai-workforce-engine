import {
  nextCronRun,
  normalizeCreateSchedule,
  SchedulingError,
} from "@1122/scheduling";
import { describe, expect, it } from "vitest";

describe("schedule cron evaluation", () => {
  it("calculates the next occurrence in the configured IANA timezone", () => {
    expect(
      nextCronRun(
        "0 9 * * *",
        "Asia/Dubai",
        new Date("2026-08-16T04:59:00.000Z"),
      ).toISOString(),
    ).toBe("2026-08-16T05:00:00.000Z");
    expect(
      nextCronRun(
        "30 2 * * *",
        "America/New_York",
        new Date("2026-03-08T06:59:00.000Z"),
      ).toISOString(),
    ).toBe("2026-03-08T07:30:00.000Z");
  });

  it("rejects invalid expressions, timezones, priorities, and JSON", () => {
    const base = {
      workerId: "22222222-2222-4222-8222-222222222222",
      name: "Daily research",
      cronExpression: "0 9 * * *",
      timezone: "Asia/Dubai",
      taskTitle: "Research",
      taskObjective: "Find opportunities",
    };
    expect(() =>
      normalizeCreateSchedule(
        { ...base, cronExpression: "not cron" },
        new Date(),
      ),
    ).toThrow(SchedulingError);
    expect(() =>
      normalizeCreateSchedule(
        { ...base, timezone: "Mars/Olympus" },
        new Date(),
      ),
    ).toThrow(SchedulingError);
    expect(() =>
      normalizeCreateSchedule({ ...base, priority: 101 }, new Date()),
    ).toThrow(SchedulingError);
    expect(() =>
      normalizeCreateSchedule(
        { ...base, taskInput: { score: Number.NaN } },
        new Date(),
      ),
    ).toThrow(SchedulingError);
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() =>
      normalizeCreateSchedule(
        { ...base, taskInput: cyclic as never },
        new Date(),
      ),
    ).toThrow(SchedulingError);
  });
});
