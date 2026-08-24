import type { WorkerService } from "@1122/worker-core";
import {
  AgentIntegrationError,
  DigitalMarketingAgentClient,
  type RemoteAgentTaskDefinition,
  type RemoteAgentUpdate,
  type RemoteTaskDispatch,
} from "./digital-marketing.client.js";

export class AgentIntegrationsService {
  constructor(
    private readonly workers: WorkerService,
    private readonly marketing: DigitalMarketingAgentClient,
  ) {}

  async updates(workerId: string): Promise<readonly RemoteAgentUpdate[]> {
    await this.requireMarketingWorker(workerId);
    return this.marketing.updates();
  }

  async tasks(workerId: string): Promise<readonly RemoteAgentTaskDefinition[]> {
    await this.requireMarketingWorker(workerId);
    return this.marketing.tasks();
  }

  async dispatch(
    workerId: string,
    input: {
      readonly taskId: string;
      readonly reference?: string;
      readonly idempotencyKey?: string;
    },
  ): Promise<RemoteTaskDispatch> {
    await this.requireMarketingWorker(workerId);
    return this.marketing.dispatch(input);
  }

  async updatesWhenConfigured(
    workerId: string,
  ): Promise<readonly RemoteAgentUpdate[]> {
    if (!this.marketing.enabled) return Object.freeze([]);
    const worker = await this.workers.get(workerId);
    return this.marketing.isWorker(worker.slug)
      ? this.marketing.updates()
      : Object.freeze([]);
  }

  private async requireMarketingWorker(workerId: string): Promise<void> {
    const worker = await this.workers.get(workerId);
    if (!this.marketing.enabled || !this.marketing.isWorker(worker.slug))
      throw new AgentIntegrationError(
        "AGENT_INTEGRATION_NOT_CONFIGURED",
        "This worker has no configured digital-marketing agent endpoint",
      );
  }
}
