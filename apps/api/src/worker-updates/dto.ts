import { Transform } from "class-transformer";
import {
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from "class-validator";

function trimmed(value: unknown): unknown {
  return typeof value === "string" ? value.trim() : value;
}

export class AskWorkerUpdateDto {
  @IsOptional()
  @IsUUID("4")
  declare conversationId?: string;

  @Transform(({ value }: { value: unknown }) => trimmed(value))
  @IsString()
  @Matches(/^[A-Za-z0-9._-]+$/)
  @MaxLength(128)
  declare operatorId: string;

  @Transform(({ value }: { value: unknown }) => trimmed(value))
  @IsString()
  @MaxLength(200)
  declare operatorName: string;
}
