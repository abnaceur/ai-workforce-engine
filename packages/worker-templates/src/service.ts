import type {
  CreateWorkerTemplateInput,
  UpdateWorkerTemplateInput,
  WorkerTemplate,
  WorkerTemplateVersion,
} from "./contracts.js";
import { WorkerTemplateError } from "./errors.js";
import type { PostgresWorkerTemplateRepository } from "./repository.js";

export class WorkerTemplateService {
  constructor(private readonly repository: PostgresWorkerTemplateRepository) {}
  create(input: CreateWorkerTemplateInput): Promise<WorkerTemplate> {
    return this.repository.create(input);
  }
  list(): Promise<readonly WorkerTemplate[]> {
    return this.repository.list();
  }
  async get(id: string): Promise<WorkerTemplate> {
    const value = await this.repository.get(id);
    if (!value)
      throw new WorkerTemplateError(
        "WORKER_TEMPLATE_NOT_FOUND",
        "Worker template was not found",
      );
    return value;
  }
  async update(
    id: string,
    input: UpdateWorkerTemplateInput,
  ): Promise<WorkerTemplate> {
    const value = await this.repository.update(id, input);
    if (!value)
      throw new WorkerTemplateError(
        "WORKER_TEMPLATE_NOT_FOUND",
        "Worker template was not found",
      );
    return value;
  }
  async versions(id: string): Promise<readonly WorkerTemplateVersion[]> {
    const values = await this.repository.versions(id);
    if (!values)
      throw new WorkerTemplateError(
        "WORKER_TEMPLATE_NOT_FOUND",
        "Worker template was not found",
      );
    return values;
  }
  async delete(id: string): Promise<void> {
    if (!(await this.repository.remove(id)))
      throw new WorkerTemplateError(
        "WORKER_TEMPLATE_NOT_FOUND",
        "Worker template was not found",
      );
  }
}
