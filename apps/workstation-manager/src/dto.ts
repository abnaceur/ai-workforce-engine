import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBase64,
  IsBoolean,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsIn,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";

const PROFILE_ID = /^[a-z][a-z0-9]*(?:[-_.][a-z0-9]+)*$/;

export class ResourceLimitsDto {
  @IsOptional()
  @IsNumber()
  @Min(0.1)
  @Max(64)
  declare cpus?: number;

  @IsOptional()
  @IsInt()
  @Min(67_108_864)
  @Max(137_438_953_472)
  declare memoryBytes?: number;

  @IsOptional()
  @IsInt()
  @Min(16)
  @Max(4096)
  declare pids?: number;

  @IsOptional()
  @IsInt()
  @Min(1_048_576)
  @Max(1_099_511_627_776)
  declare workspaceBytes?: number;
}

export class CreateWorkstationDto {
  @IsUUID("4")
  declare workstationId: string;

  @IsUUID("4")
  declare workerId: string;

  @IsString()
  @Matches(PROFILE_ID)
  @MaxLength(100)
  declare profileId: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => ResourceLimitsDto)
  declare resourceLimits?: ResourceLimitsDto;
}

export class ExecWorkstationDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(4096, { each: true })
  declare command: string[];

  @IsOptional()
  @IsString()
  @MaxLength(4096)
  declare cwd?: string;

  @IsOptional()
  @IsObject()
  declare environment?: Record<string, string>;

  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(300_000)
  declare timeoutMs?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10_485_760)
  declare maxOutputBytes?: number;
}

export class WriteWorkstationFileDto {
  @IsString()
  @MaxLength(4096)
  declare path: string;

  @IsString()
  @IsBase64()
  @MaxLength(13_981_016)
  declare contentBase64: string;
}

export class DestroyWorkstationQueryDto {
  @IsOptional()
  @IsBoolean()
  @Type(() => Boolean)
  declare retainWorkspace?: boolean;
}

export class ReadFileQueryDto {
  @IsString()
  @MaxLength(4096)
  declare path: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_485_760)
  declare maxBytes?: number;
}

export class ReadLogsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000)
  declare tail?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_485_760)
  declare maxBytes?: number;
}

export class CaptureScreenDto {
  @IsIn(["desktop", "browser"])
  declare target: "desktop" | "browser";

  @IsOptional()
  @IsInt()
  @Min(1_024)
  @Max(10_485_760)
  declare maxBytes?: number;
}

export class StartScreenStreamDto {
  @IsIn(["desktop", "browser"])
  declare target: "desktop" | "browser";

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  declare framesPerSecond?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(300)
  declare durationSeconds?: number;
}

export class ReadScreenFrameQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1_024)
  @Max(10_485_760)
  declare maxBytes?: number;
}
