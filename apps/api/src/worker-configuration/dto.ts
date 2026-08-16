import { Transform } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsString,
  Matches,
  MaxLength,
} from "class-validator";

const PERMISSION = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)+$/;

export class ConfigureWorkerToolDto {
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsString({ each: true })
  @Matches(PERMISSION, { each: true })
  declare permissions: string[];

  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.trim() : value,
  )
  @IsString()
  @Matches(/^[A-Za-z0-9._-]+$/)
  @MaxLength(128)
  declare operatorId: string;
}
