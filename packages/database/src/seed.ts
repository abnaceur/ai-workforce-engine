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
        WITH inserted AS (
          INSERT INTO domains (
            slug, name, description, objectives, constraints, policies,
            default_skill_ids, default_tool_ids, version
          )
          VALUES (
            $1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb,
            '[]'::jsonb, '[]'::jsonb, 1
          )
          ON CONFLICT (slug) WHERE deleted_at IS NULL DO NOTHING
          RETURNING *
        )
        SELECT
          id, slug, name, description, objectives, constraints, policies,
          default_skill_ids, default_tool_ids, version, updated_at
        FROM inserted
        UNION ALL
        SELECT
          id, slug, name, description, objectives, constraints, policies,
          default_skill_ids, default_tool_ids, version, updated_at
        FROM domains
        WHERE slug = $1 AND deleted_at IS NULL
        LIMIT 1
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
    )) as Array<{
      id: string;
      slug: string;
      name: string;
      description: string;
      objectives: unknown;
      constraints: unknown;
      policies: unknown;
      default_skill_ids: unknown;
      default_tool_ids: unknown;
      version: number;
      updated_at: Date;
    }>;

    const domain = rows[0];
    if (!domain) throw new Error("System domain seed did not return an id");

    await manager.query(
      `
        INSERT INTO domain_versions (
          domain_id, version, slug, name, description, objectives, constraints,
          policies, default_skill_ids, default_tool_ids, created_at
        )
        VALUES (
          $1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb,
          $9::jsonb, $10::jsonb, $11
        )
        ON CONFLICT (domain_id, version) DO NOTHING
      `,
      [
        domain.id,
        domain.version,
        domain.slug,
        domain.name,
        domain.description,
        JSON.stringify(domain.objectives),
        JSON.stringify(domain.constraints),
        JSON.stringify(domain.policies),
        JSON.stringify(domain.default_skill_ids),
        JSON.stringify(domain.default_tool_ids),
        domain.updated_at,
      ],
    );
    return Object.freeze({ digitalMarketingDomainId: domain.id });
  });
}
