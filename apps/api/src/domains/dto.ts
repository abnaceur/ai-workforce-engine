import { Transform, Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayUnique,
  IsBoolean,
  IsIn,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsNumber,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { DOMAIN_TARGET_PERIODS } from "@1122/worker-protocol";

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function trim(value: unknown): unknown {
  return typeof value === "string" ? value.trim() : value;
}

function trimArray(value: unknown): unknown {
  return Array.isArray(value) ? value.map(trim) : value;
}

class DomainTargetDto {
  @Transform(({ value }: { value: unknown }) => trim(value))
  @IsString()
  @Matches(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/)
  @MaxLength(100)
  declare metric: string;

  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.0001)
  @Max(1_000_000)
  declare value: number;

  @IsIn(DOMAIN_TARGET_PERIODS)
  declare period: "hour" | "day" | "week" | "month";

  @IsBoolean()
  declare enabled: boolean;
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
  @Transform(({ value }: { value: unknown }) => trimArray(value))
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(1_000, { each: true })
  declare responsibilities?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => DomainTargetDto)
  declare targets?: DomainTargetDto[];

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
