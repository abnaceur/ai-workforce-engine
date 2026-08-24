import { Transform } from "class-transformer";
import { IsString, Matches, MaxLength } from "class-validator";

export class SelectCodexModelDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.trim() : value,
  )
  @IsString()
  @Matches(/^[a-z0-9][a-z0-9.-]*$/)
  @MaxLength(100)
  declare model: string;
}
