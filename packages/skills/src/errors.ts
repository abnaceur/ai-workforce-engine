export type SkillErrorCode =
  | "SKILL_DEFINITION_INVALID"
  | "SKILL_PATH_INVALID"
  | "SKILL_NOT_FOUND"
  | "SKILL_VERSION_CONFLICT"
  | "SKILL_ASSIGNMENT_INVALID";

export class SkillError extends Error {
  constructor(
    readonly code: SkillErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "SkillError";
  }
}

export class SkillDefinitionError extends SkillError {
  constructor(message: string) {
    super("SKILL_DEFINITION_INVALID", message);
    this.name = "SkillDefinitionError";
  }
}

export class SkillPathError extends SkillError {
  constructor() {
    super(
      "SKILL_PATH_INVALID",
      "Skill path must resolve to a SKILL.md file inside the configured root",
    );
    this.name = "SkillPathError";
  }
}

export class SkillNotFoundError extends SkillError {
  constructor(skillId: string) {
    super("SKILL_NOT_FOUND", `Skill ${skillId} was not found`);
    this.name = "SkillNotFoundError";
  }
}

export class SkillVersionConflictError extends SkillError {
  constructor(slug: string, version: number) {
    super(
      "SKILL_VERSION_CONFLICT",
      `Skill ${slug} version ${version} conflicts with registered content or ordering`,
    );
    this.name = "SkillVersionConflictError";
  }
}

export class SkillAssignmentError extends SkillError {
  constructor() {
    super(
      "SKILL_ASSIGNMENT_INVALID",
      "Skill assignment references an unavailable worker or skill",
    );
    this.name = "SkillAssignmentError";
  }
}
