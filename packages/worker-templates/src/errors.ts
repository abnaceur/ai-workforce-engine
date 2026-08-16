export class WorkerTemplateError extends Error {
  constructor(
    readonly code:
      | "WORKER_TEMPLATE_NOT_FOUND"
      | "WORKER_TEMPLATE_DUPLICATE"
      | "WORKER_TEMPLATE_VERSION_CONFLICT"
      | "WORKER_TEMPLATE_REFERENCE_INVALID",
    message: string,
  ) {
    super(message);
    this.name = "WorkerTemplateError";
  }
}
