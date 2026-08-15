import { Transform } from "class-transformer";
import {
  ArrayMaxSize,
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
} from "class-validator";

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function trim(value: unknown): unknown {
  return typeof value === "string" ? value.trim() : value;
}

function trimArray(value: unknown): unknown {
  return Array.isArray(value) ? value.map(trim) : value;
}

class DomainFieldsDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trimArray(value))
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(1_000, { each: true })
  declare objectives?: string[];

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trimArray(value))
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(1_000, { each: true })
  declare constraints?: string[];

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trimArray(value))
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(1_000, { each: true })
  declare policies?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID("4", { each: true })
  declare defaultSkillIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID("4", { each: true })
  declare defaultToolIds?: string[];
}

export class CreateDomainDto extends DomainFieldsDto {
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
  @MaxLength(4_000)
  declare description: string;
}

export class UpdateDomainDto extends DomainFieldsDto {
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  declare version: number;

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
  @MaxLength(4_000)
  declare description?: string;
}
