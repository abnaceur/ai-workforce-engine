import { Transform } from "class-transformer";
import {
  IsNotEmpty,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateIf,
} from "class-validator";
import {
  WORKER_ENVIRONMENT_IDS,
  WORKER_LANGUAGE_CODES,
  type WorkerEnvironmentId,
  type WorkerLanguageCode,
} from "@1122/worker-protocol";

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REFERENCE_PATTERN = /^[a-z][a-z0-9]*(?:[-_.][a-z0-9]+)*$/;

function trim(value: unknown): unknown {
  return typeof value === "string" ? value.trim() : value;
}

export class CreateWorkerDto {
  @Transform(({ value }: { value: unknown }) => trim(value))
  @IsString()
  @Matches(SLUG_PATTERN)
  @MaxLength(63)
  declare slug: string;

  @Transform(({ value }: { value: unknown }) => trim(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  declare name: string;

  @Transform(({ value }: { value: unknown }) => trim(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  declare role: string;

  @IsOptional()
  @IsString()
  @MaxLength(4_000)
  declare description?: string;

  @IsUUID("4")
  declare domainId: string;

  @IsOptional()
  @IsString()
  @Matches(REFERENCE_PATTERN)
  @MaxLength(200)
  declare avatarId?: string;

  @IsOptional()
  @IsString()
  @Matches(REFERENCE_PATTERN)
  @MaxLength(200)
  declare voiceId?: string;

  @IsOptional()
  @IsIn(WORKER_LANGUAGE_CODES)
  declare languageCode?: WorkerLanguageCode;

  @IsOptional()
  @IsIn(WORKER_ENVIRONMENT_IDS)
  declare environmentId?: WorkerEnvironmentId;

  @IsString()
  @Matches(REFERENCE_PATTERN)
  @MaxLength(200)
  declare runtimeProfileId: string;

  @IsOptional()
  @IsString()
  @Matches(REFERENCE_PATTERN)
  @MaxLength(200)
  declare workstationProfileId?: string;
}

export class UpdateWorkerDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trim(value))
  @IsString()
  @Matches(SLUG_PATTERN)
  @MaxLength(63)
  declare slug?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trim(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  declare name?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trim(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  declare role?: string;

  @ValidateIf((_, value: unknown) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(4_000)
  declare description?: string | null;

  @IsOptional()
  @IsUUID("4")
  declare domainId?: string;

  @ValidateIf((_, value: unknown) => value !== null && value !== undefined)
  @IsString()
  @Matches(REFERENCE_PATTERN)
  @MaxLength(200)
  declare avatarId?: string | null;

  @ValidateIf((_, value: unknown) => value !== null && value !== undefined)
  @IsString()
  @Matches(REFERENCE_PATTERN)
  @MaxLength(200)
  declare voiceId?: string | null;

  @IsOptional()
  @IsIn(WORKER_LANGUAGE_CODES)
  declare languageCode?: WorkerLanguageCode;

  @IsOptional()
  @IsIn(WORKER_ENVIRONMENT_IDS)
  declare environmentId?: WorkerEnvironmentId;

  @IsOptional()
  @IsString()
  @Matches(REFERENCE_PATTERN)
  @MaxLength(200)
  declare runtimeProfileId?: string;

  @ValidateIf((_, value: unknown) => value !== null && value !== undefined)
  @IsString()
  @Matches(REFERENCE_PATTERN)
  @MaxLength(200)
  declare workstationProfileId?: string | null;
}
