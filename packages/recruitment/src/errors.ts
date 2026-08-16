export class RecruitmentError extends Error {
  constructor(
    readonly code:
      | "RECRUITMENT_NOT_FOUND"
      | "RECRUITMENT_INVALID_STATE"
      | "RECRUITMENT_VALIDATION",
    message: string,
  ) {
    super(message);
    this.name = "RecruitmentError";
  }
}

export class RecruitmentNotFoundError extends RecruitmentError {
  constructor() {
    super("RECRUITMENT_NOT_FOUND", "Recruitment was not found");
    this.name = "RecruitmentNotFoundError";
  }
}

export class RecruitmentStateError extends RecruitmentError {
  constructor(message = "Recruitment is not ready to hire") {
    super("RECRUITMENT_INVALID_STATE", message);
    this.name = "RecruitmentStateError";
  }
}

export class RecruitmentValidationError extends RecruitmentError {
  constructor(message = "Recruitment input is invalid") {
    super("RECRUITMENT_VALIDATION", message);
    this.name = "RecruitmentValidationError";
  }
}
