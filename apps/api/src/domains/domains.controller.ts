import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from "@nestjs/common";
import type { DomainService } from "@1122/worker-core";
import type { Domain, DomainVersion } from "@1122/worker-protocol";

import { DOMAIN_SERVICE } from "../tokens.js";
import { CreateDomainDto, UpdateDomainDto } from "./dto.js";

const domainIdPipe = new ParseUUIDPipe({ version: "4" });

function requireUniqueTargetMetrics(
  targets: readonly { readonly metric: string }[] | undefined,
): void {
  if (
    targets &&
    new Set(targets.map(({ metric }) => metric)).size !== targets.length
  )
    throw new BadRequestException("Domain target metrics must be unique");
}

@Controller("domains")
export class DomainsController {
  constructor(
    @Inject(DOMAIN_SERVICE) private readonly domains: DomainService,
  ) {}

  @Post()
  create(@Body() input: CreateDomainDto): Promise<Domain> {
    requireUniqueTargetMetrics(input.targets);
    return this.domains.create(input);
  }

  @Get()
  list(): Promise<readonly Domain[]> {
    return this.domains.list();
  }

  @Get(":id/versions")
  versions(
    @Param("id", domainIdPipe) id: string,
  ): Promise<readonly DomainVersion[]> {
    return this.domains.versions(id);
  }

  @Get(":id")
  get(@Param("id", domainIdPipe) id: string): Promise<Domain> {
    return this.domains.get(id);
  }

  @Patch(":id")
  update(
    @Param("id", domainIdPipe) id: string,
    @Body() input: UpdateDomainDto,
  ): Promise<Domain> {
    const { version: expectedVersion, ...changes } = input;
    if (Object.keys(changes).length === 0)
      throw new BadRequestException("At least one domain field is required");
    requireUniqueTargetMetrics(changes.targets);
    return this.domains.update(id, { expectedVersion, ...changes });
  }

  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@Param("id", domainIdPipe) id: string): Promise<void> {
    await this.domains.delete(id);
  }
}
