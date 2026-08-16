import type {
  HireResult,
  Recruitment,
  StartRecruitmentInput,
  WorkerActivator,
} from "./contracts.js";
import { RecruitmentStateError } from "./errors.js";
import { evaluateWorkerReadiness } from "./readiness.js";
import type { PostgresRecruitmentRepository } from "./repository.js";

export class RecruitmentService {
  constructor(
    private readonly repository: PostgresRecruitmentRepository,
    private readonly activator: WorkerActivator,
    private readonly runtimeProfileIds: readonly string[],
  ) {}

  start(workerId: string, input: StartRecruitmentInput): Promise<Recruitment> {
    return this.repository.start(workerId, input);
  }

  get(workerId: string): Promise<Recruitment> {
    return this.repository.get(workerId);
  }

  async evaluate(workerId: string, operatorId: string): Promise<Recruitment> {
    const facts = await this.repository.facts(workerId, this.runtimeProfileIds);
    return this.repository.saveChecks(
      workerId,
      evaluateWorkerReadiness(facts),
      operatorId,
    );
  }

  async hire(workerId: string, operatorId: string): Promise<HireResult> {
    const candidate = await this.repository.get(workerId);
    if (
      candidate.status !== "ready_to_hire" ||
      candidate.checks.length === 0 ||
      candidate.checks.some(({ status }) => status !== "passed")
    )
      throw new RecruitmentStateError();
    const worker = await this.activator.activate(workerId);
    const recruitment = await this.repository.markHired(workerId, operatorId);
    return Object.freeze({ recruitment, worker });
  }
}
