import { Type, Transform } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsISO8601,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";

const trim = (value: unknown) =>
  typeof value === "string" ? value.trim() : value;

class ResearchSourceDto {
  @Transform(({ value }: { value: unknown }) => trim(value))
  @IsUrl({ protocols: ["http", "https"], require_protocol: true })
  @MaxLength(2_000)
  declare url: string;

  @Transform(({ value }: { value: unknown }) => trim(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  declare title: string;

  @Transform(({ value }: { value: unknown }) => trim(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(10_000)
  declare excerpt: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  declare publishedAt?: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  declare retrievedAt?: string;

  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(1)
  declare confidence: number;
}

export class RunMarketingResearchDto {
  @IsOptional()
  @IsUUID("4")
  declare taskId?: string;

  @Transform(({ value }: { value: unknown }) => trim(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(2_000)
  declare objective: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  declare targetCount?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(1)
  declare minimumRelevance?: number;

  @IsArray()
  @ArrayMaxSize(200)
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ResearchSourceDto)
  declare sources: ResearchSourceDto[];
}
