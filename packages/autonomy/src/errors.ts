import { TaskQueueError } from "@1122/task-queue";

export class AutonomousExecutionError extends TaskQueueError {
  constructor(code: string, message: string, retryable: boolean) {
    super(code, message, retryable);
    this.name = "AutonomousExecutionError";
  }
}

export class AutonomousWorkerBusyError extends AutonomousExecutionError {
  constructor(status: string) {
    super(
      "AUTONOMOUS_WORKER_BUSY",
      `Worker cannot claim autonomous work while ${status}`,
      true,
    );
    this.name = "AutonomousWorkerBusyError";
  }
}
