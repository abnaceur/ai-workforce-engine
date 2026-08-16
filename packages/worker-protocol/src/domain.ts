export const DOMAIN_TARGET_PERIODS = ["hour", "day", "week", "month"] as const;

export type DomainTargetPeriod = (typeof DOMAIN_TARGET_PERIODS)[number];

export interface DomainTarget {
  readonly metric: string;
  readonly value: number;
  readonly period: DomainTargetPeriod;
  readonly enabled: boolean;
}

export interface Domain {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly objectives: readonly string[];
  readonly constraints: readonly string[];
  readonly policies: readonly string[];
  readonly responsibilities: readonly string[];
  readonly targets: readonly DomainTarget[];
  readonly defaultSkillIds: readonly string[];
  readonly defaultToolIds: readonly string[];
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface DomainVersion extends Omit<Domain, "id" | "updatedAt"> {
  readonly id: string;
  readonly domainId: string;
}

export interface CreateDomainInput {
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly objectives?: readonly string[];
  readonly constraints?: readonly string[];
  readonly policies?: readonly string[];
  readonly responsibilities?: readonly string[];
  readonly targets?: readonly DomainTarget[];
  readonly defaultSkillIds?: readonly string[];
  readonly defaultToolIds?: readonly string[];
}

export interface UpdateDomainInput {
  readonly expectedVersion: number;
  readonly slug?: string;
  readonly name?: string;
  readonly description?: string;
  readonly objectives?: readonly string[];
  readonly constraints?: readonly string[];
  readonly policies?: readonly string[];
  readonly responsibilities?: readonly string[];
  readonly targets?: readonly DomainTarget[];
  readonly defaultSkillIds?: readonly string[];
  readonly defaultToolIds?: readonly string[];
}
