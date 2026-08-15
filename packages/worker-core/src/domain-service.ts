import type {
  CreateDomainInput,
  Domain,
  DomainVersion,
  UpdateDomainInput,
} from "@1122/worker-protocol";

import { DomainNotFoundError } from "./errors.js";
import type { DomainRepository } from "./domain-repository.js";

export class DomainService {
  constructor(private readonly repository: DomainRepository) {}

  create(input: CreateDomainInput): Promise<Domain> {
    return this.repository.create(input);
  }

  list(): Promise<readonly Domain[]> {
    return this.repository.list();
  }

  async get(id: string): Promise<Domain> {
    const domain = await this.repository.findById(id);
    if (!domain) throw new DomainNotFoundError(id);
    return domain;
  }

  async update(id: string, input: UpdateDomainInput): Promise<Domain> {
    const domain = await this.repository.update(id, input);
    if (!domain) throw new DomainNotFoundError(id);
    return domain;
  }

  async versions(id: string): Promise<readonly DomainVersion[]> {
    const versions = await this.repository.listVersions(id);
    if (!versions) throw new DomainNotFoundError(id);
    return versions;
  }

  async delete(id: string): Promise<void> {
    if (!(await this.repository.softDelete(id)))
      throw new DomainNotFoundError(id);
  }
}
