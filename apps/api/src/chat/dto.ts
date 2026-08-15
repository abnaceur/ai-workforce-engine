import { Transform } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from "class-validator";

const trim = (value: unknown): unknown =>
  typeof value === "string" ? value.trim() : value;

export class SendWorkerMessageDto {
  @IsOptional()
  @IsUUID("4")
  declare conversationId?: string;

  @Transform(({ value }: { value: unknown }) => trim(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  declare operatorId: string;

  @Transform(({ value }: { value: unknown }) => trim(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  declare operatorName: string;

  @Transform(({ value }: { value: unknown }) => trim(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(20_000)
  declare content: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsUUID("4", { each: true })
  declare attachmentIds?: string[];

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  declare priority?: number;
}
