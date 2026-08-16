import { CronExpressionParser } from "cron-parser";

import { SchedulingError } from "./errors.js";

export function validateTimezone(timezone: string): string {
  const normalized = timezone.trim();
  if (!normalized || normalized.length > 100)
    throw new SchedulingError("SCHEDULE_INVALID", "Timezone is invalid");
  try {
    new Intl.DateTimeFormat("en", { timeZone: normalized }).format(new Date());
  } catch {
    throw new SchedulingError("SCHEDULE_INVALID", "Timezone is invalid");
  }
  return normalized;
}

export function nextCronRun(
  cronExpression: string,
  timezone: string,
  after: Date,
): Date {
  const normalized = cronExpression.trim().replace(/\s+/g, " ");
  if (normalized.split(" ").length !== 5 || normalized.length > 200)
    throw new SchedulingError(
      "SCHEDULE_INVALID",
      "Cron expression must contain five fields",
    );
  const zone = validateTimezone(timezone);
  if (!Number.isFinite(after.getTime()))
    throw new SchedulingError("SCHEDULE_INVALID", "Schedule date is invalid");
  try {
    return CronExpressionParser.parse(normalized, {
      currentDate: after,
      tz: zone,
    })
      .next()
      .toDate();
  } catch {
    throw new SchedulingError("SCHEDULE_INVALID", "Cron expression is invalid");
  }
}

export function normalizeCron(cronExpression: string): string {
  const normalized = cronExpression.trim().replace(/\s+/g, " ");
  nextCronRun(normalized, "UTC", new Date(0));
  return normalized;
}
