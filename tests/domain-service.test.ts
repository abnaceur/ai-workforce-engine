import { randomUUID } from "node:crypto";

import {
  DomainNotFoundError,
  DomainService,
  DomainVersionConflictError,
  type DomainRepository,
} from "@1122/worker-core";
import type {
  CreateDomainInput,
  Domain,
  DomainVersion,
  UpdateDomainInput,
} from "@1122/worker-protocol";
import { beforeEach, describe, expect, it } from "vitest";

function makeDomain(overrides: Partial<Domain> = {}): Domain {
  const now = new Date("2026-08-15T00:00:00.000Z");
  return {
    id: randomUUID(),
    slug: "research",
    name: "Research",
    description: "Evidence-based research",
    objectives: [],
    constraints: [],
    policies: [],
    responsibilities: [],
    targets: [],
    defaultSkillIds: [],
    defaultToolIds: [],
    version: 1,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

class MemoryDomainRepository implements DomainRepository {
  domain: Domain | undefined;
  versions: DomainVersion[] = [];

  async create(input: CreateDomainInput): Promise<Domain> {
    this.domain = makeDomain(input);
    this.versions = [
      { ...this.domain, id: randomUUID(), domainId: this.domain.id },
    ];
    return this.domain;
  }

  async list(): Promise<readonly Domain[]> {
    return this.domain ? [this.domain] : [];
  }

  async findById(id: string): Promise<Domain | undefined> {
    return this.domain?.id === id ? this.domain : undefined;
  }

  async update(
    id: string,
    input: UpdateDomainInput,
  ): Promise<Domain | undefined> {
    if (this.domain?.id !== id) return undefined;
    const { expectedVersion, ...changes } = input;
    if (expectedVersion !== this.domain.version)
      throw new DomainVersionConflictError(
        expectedVersion,
        this.domain.version,
      );
    this.domain = {
      ...this.domain,
      ...changes,
      version: this.domain.version + 1,
    };
    this.versions.push({
      ...this.domain,
      id: randomUUID(),
      domainId: this.domain.id,
    });
    return this.domain;
  }

  async listVersions(
    id: string,
  ): Promise<readonly DomainVersion[] | undefined> {
    return this.domain?.id === id ? this.versions : undefined;
  }

  async softDelete(id: string): Promise<boolean> {
    if (this.domain?.id !== id) return false;
    this.domain = undefined;
    return true;
  }
}

describe("DomainService", () => {
  let repository: MemoryDomainRepository;
  let service: DomainService;

  beforeEach(() => {
    repository = new MemoryDomainRepository();
    service = new DomainService(repository);
  });

  it("delegates domain creation, retrieval, update, and history", async () => {
    const created = await service.create({
      slug: "research",
      name: "Research",
      description: "Evidence-based research",
      objectives: ["Find reliable sources"],
    });
    expect(await service.list()).toEqual([created]);
    expect(await service.get(created.id)).toBe(created);

    const updated = await service.update(created.id, {
      expectedVersion: 1,
      name: "Applied Research",
    });
    expect(updated).toMatchObject({ name: "Applied Research", version: 2 });
    expect(await service.versions(created.id)).toHaveLength(2);
  });

  it("reports missing domains consistently", async () => {
    const missingId = randomUUID();
    await expect(service.get(missingId)).rejects.toBeInstanceOf(
      DomainNotFoundError,
    );
    await expect(
      service.update(missingId, { expectedVersion: 1, name: "Missing" }),
    ).rejects.toBeInstanceOf(DomainNotFoundError);
    await expect(service.versions(missingId)).rejects.toBeInstanceOf(
      DomainNotFoundError,
    );
    await expect(service.delete(missingId)).rejects.toBeInstanceOf(
      DomainNotFoundError,
    );
  });

  it("deletes an existing domain", async () => {
    const created = await service.create({
      slug: "research",
      name: "Research",
      description: "Evidence-based research",
    });
    await service.delete(created.id);
    expect(await service.list()).toEqual([]);
  });
});
