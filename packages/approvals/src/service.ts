import type { EventBus } from "@1122/events";

import type {
  ApprovalRequest,
  CreateApprovalRequestInput,
  ResolveApprovalInput,
} from "./contracts.js";
import { ApprovalNotFoundError } from "./errors.js";
import type {
  ApprovalMutationResult,
  ApprovalRepository,
} from "./repository.js";

export class ApprovalService {
  constructor(
    private readonly repository: ApprovalRepository,
    private readonly eventBus: EventBus,
  ) {}

  async request(input: CreateApprovalRequestInput): Promise<ApprovalRequest> {
    return this.publish(await this.repository.request(input));
  }

  async get(id: string): Promise<ApprovalRequest> {
    const approval = await this.repository.findById(id);
    if (!approval) throw new ApprovalNotFoundError();
    return approval;
  }

  listPending(workerId: string): Promise<readonly ApprovalRequest[]> {
    return this.repository.listPending(workerId);
  }

  async approve(
    id: string,
    input: ResolveApprovalInput,
    now?: Date,
  ): Promise<ApprovalRequest> {
    return this.publish(await this.repository.approve(id, input, now));
  }

  async reject(
    id: string,
    input: ResolveApprovalInput,
    now?: Date,
  ): Promise<ApprovalRequest> {
    return this.publish(await this.repository.reject(id, input, now));
  }

  async expire(id: string, now?: Date): Promise<ApprovalRequest> {
    return this.publish(await this.repository.expire(id, now));
  }

  private async publish(result: ApprovalMutationResult): Promise<ApprovalRequest> {
    for (const event of result.events) await this.eventBus.publish(event);
    return result.approval;
  }
}
