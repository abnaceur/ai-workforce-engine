import { Transform } from "class-transformer";
import { IsOptional, IsString, Matches, MaxLength } from "class-validator";

const trim = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() : value;

export class DispatchAgentTaskDto {
  @Transform(trim)
  @IsString()
  @Matches(/^[a-z][a-z0-9-]{1,79}$/)
  declare taskId: string;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(500)
  declare reference?: string;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9._:-]+$/)
  @MaxLength(128)
  declare idempotencyKey?: string;
}
