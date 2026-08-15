export interface SkillDefinition {
  readonly slug: string;
  readonly name: string;
  readonly version: number;
  readonly description: string;
  readonly purpose: string;
  readonly inputs: readonly string[];
  readonly outputs: readonly string[];
  readonly constraints: readonly string[];
  readonly allowedTools: readonly string[];
  readonly validation: readonly string[];
  readonly failureHandling: readonly string[];
}

export interface Skill {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly version: number;
  readonly definitionPath: string;
  readonly contentHash: string;
  readonly allowedTools: readonly string[];
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface LoadedSkill extends Skill {
  readonly definition: SkillDefinition;
}

export interface RegisterSkillInput {
  readonly definitionPath: string;
}
