import type { DataSource } from "typeorm";

import { withTransaction } from "./database.js";

export interface SeedResult {
  readonly digitalMarketingDomainId: string;
}

export async function seedSystemData(
  dataSource: DataSource,
): Promise<SeedResult> {
  return withTransaction(dataSource, async (manager) => {
    const rows = (await manager.query(
      `
        INSERT INTO domains (
          slug, name, description, objectives, constraints, policies, version
        )
        VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb, 1)
        ON CONFLICT (slug) WHERE deleted_at IS NULL
        DO UPDATE SET
          name = EXCLUDED.name,
          description = EXCLUDED.description,
          objectives = EXCLUDED.objectives,
          constraints = EXCLUDED.constraints,
          policies = EXCLUDED.policies
        RETURNING id
      `,
      [
        "digital-marketing",
        "Digital Marketing",
        "Research, prepare, validate, and measure audience-focused campaigns.",
        JSON.stringify(["Create evidence-based marketing opportunities"]),
        JSON.stringify([
          "Do not fabricate facts",
          "Require approval before publishing",
        ]),
        JSON.stringify([
          "Cite sources",
          "Protect credentials and audience data",
        ]),
      ],
    )) as Array<{ id: string }>;

    const domain = rows[0];
    if (!domain) throw new Error("System domain seed did not return an id");
    return Object.freeze({ digitalMarketingDomainId: domain.id });
  });
}
