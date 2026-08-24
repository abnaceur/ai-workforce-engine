import { Transform } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIP,
  IsString,
  Matches,
  MaxLength,
} from "class-validator";

const PERMISSION = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)+$/;

const trim = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() : value;

export class ConfigureWorkerToolDto {
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsString({ each: true })
  @Matches(PERMISSION, { each: true })
  declare permissions: string[];

  @Transform(trim)
  @IsString()
  @Matches(/^[A-Za-z0-9._-]+$/)
  @MaxLength(128)
  declare operatorId: string;
}

export class WorkerRemoteServerDto {
  @Transform(trim)
  @IsString()
  @IsIP()
  @MaxLength(45)
  declare host: string;

  @Transform(trim)
  @IsString()
  @Matches(/^[A-Za-z_][A-Za-z0-9._-]{0,63}$/)
  @MaxLength(64)
  declare username: string;

  @Transform(trim)
  @IsString()
  @Matches(/^\/[^\0\r\n]*$/u)
  @MaxLength(2048)
  declare reportPath: string;

  @Transform(trim)
  @IsString()
  @Matches(/^[A-Za-z0-9._-]+$/)
  @MaxLength(128)
  declare operatorId: string;
}

export class WorkerRemoteServerIdentityDto {
  @Transform(trim)
  @IsString()
  @Matches(/^[A-Za-z0-9._-]+$/)
  @MaxLength(128)
  declare operatorId: string;
}
