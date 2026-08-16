import { Transform } from "class-transformer";
import { IsOptional, IsString, Matches, MaxLength } from "class-validator";

const REFERENCE = /^[a-z][a-z0-9]*(?:[-_.][a-z0-9]+)*$/;

function trimmed(value: unknown): unknown {
  return typeof value === "string" ? value.trim() : value;
}

export class OperatorDto {
  @Transform(({ value }: { value: unknown }) => trimmed(value))
  @IsString()
  @Matches(/^[A-Za-z0-9._-]+$/)
  @MaxLength(128)
  declare operatorId: string;
}

export class StartRecruitmentDto extends OperatorDto {
  @Transform(({ value }: { value: unknown }) => trimmed(value))
  @IsString()
  @MaxLength(20_000)
  declare jobDescription: string;

  @IsOptional()
  @IsString()
  @Matches(REFERENCE)
  @MaxLength(200)
  declare templateId?: string;

  @IsOptional()
  @IsString()
  @Matches(REFERENCE)
  @MaxLength(200)
  declare workerProfileId?: string;
}
