import { Type, Transform } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REFERENCE = /^[a-z][a-z0-9]*(?:[-_.][a-z0-9]+)*$/;
const PERMISSION = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)+$/;
const trim = (value: unknown) =>
  typeof value === "string" ? value.trim() : value;

class ToolDefaultDto {
  @IsUUID("4")
  declare toolId: string;

  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsString({ each: true })
  @Matches(PERMISSION, { each: true })
  declare permissions: string[];
}

class TemplateFieldsDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trim(value))
  @IsString()
  @Matches(SLUG)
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
  @MaxLength(4_000)
  declare description?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trim(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  declare role?: string;

  @IsOptional()
  @IsUUID("4")
  declare domainId?: string;

  @IsOptional()
  @IsString()
  @Matches(REFERENCE)
  @MaxLength(200)
  declare avatarId?: string;

  @IsOptional()
  @IsString()
  @Matches(REFERENCE)
  @MaxLength(200)
  declare voiceId?: string;

  @IsOptional()
  @IsString()
  @Matches(REFERENCE)
  @MaxLength(200)
  declare runtimeProfileId?: string;

  @IsOptional()
  @IsString()
  @Matches(REFERENCE)
  @MaxLength(200)
  declare workstationProfileId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID("4", { each: true })
  declare defaultSkillIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ToolDefaultDto)
  declare defaultTools?: ToolDefaultDto[];
}

export class CreateWorkerTemplateDto extends TemplateFieldsDto {
  declare slug: string;
  declare name: string;
  declare role: string;
  declare domainId: string;
  declare runtimeProfileId: string;
}

export class UpdateWorkerTemplateDto extends TemplateFieldsDto {
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  declare version: number;
}
