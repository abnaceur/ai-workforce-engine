import type { AvatarManifest } from "@1122/avatar-protocol";
import type { DataSource, EntityManager } from "typeorm";
import {
  AMARA_AFRICA_AVATAR_MANIFEST,
  EMIRATI_MAN_AVATAR_MANIFEST,
  EMIRATI_WOMAN_AVATAR_MANIFEST,
  KAI_1122_AVATAR_MANIFEST,
  LAYLA_HIJAB_AVATAR_MANIFEST,
  MEI_1122_AVATAR_MANIFEST,
  compareAvatarVersions,
  hashAvatarManifest,
  MAGHREB_1122_AVATAR_MANIFEST,
  MRH_RAOUF_AVATAR_MANIFEST,
  MOUNIR_AVATAR_MANIFEST,
} from "@1122/avatar-registry";

import { withTransaction } from "./database.js";

export const MOUNIR_DIGITAL_MARKETING_RESPONSIBILITIES = Object.freeze([
  "Research AI trends",
  "Research topics relevant to 1122",
  "Develop content ideas",
  "Plan campaigns",
  "Prepare social posts",
  "Generate visual briefs",
  "Process video",
  "Review campaign analytics",
]);

export const MOUNIR_DIGITAL_MARKETING_TARGETS = Object.freeze([
  Object.freeze({
    metric: "content-opportunities",
    value: 3,
    period: "day" as const,
    enabled: true,
  }),
]);

function canonicalJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalJson);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, canonicalJson(item)]),
    );
  return value;
}

function sameJson(left: unknown, right: unknown): boolean {
  return (
    JSON.stringify(canonicalJson(left)) === JSON.stringify(canonicalJson(right))
  );
}

function mutationRows<Row>(result: unknown): Row[] {
  if (!Array.isArray(result))
    throw new Error("Seed mutation returned invalid data");
  return (
    Array.isArray(result[0]) && typeof result[1] === "number"
      ? result[0]
      : result
  ) as Row[];
}

async function seedAdditionalAvatar(
  manager: EntityManager,
  manifest: AvatarManifest,
): Promise<void> {
  const hash = hashAvatarManifest(manifest);
  await manager.query(
    `INSERT INTO avatars (id, name, current_version)
     VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`,
    [manifest.id, manifest.name, manifest.version],
  );
  const rows = (await manager.query(
    `SELECT current_version, deleted_at FROM avatars WHERE id = $1`,
    [manifest.id],
  )) as Array<{ current_version: string; deleted_at: Date | null }>;
  const avatar = rows[0];
  if (!avatar || avatar.deleted_at)
    throw new Error(`System avatar seed conflicts with ${manifest.name}`);
  const activeVersion =
    compareAvatarVersions(avatar.current_version, manifest.version) > 0
      ? avatar.current_version
      : manifest.version;
  const animations = [
    ...new Set(
      Object.values(manifest.animations.clipMap).filter(
        (value): value is string => typeof value === "string",
      ),
    ),
  ].sort();
  await manager.query(
    `INSERT INTO avatar_versions (
       avatar_id, name, version, model_path, license, capabilities,
       animations, face_support, viseme_support, manifest, content_hash
     ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9,$10::jsonb,$11)
     ON CONFLICT (avatar_id, version) DO NOTHING`,
    [
      manifest.id,
      manifest.name,
      manifest.version,
      manifest.model.path,
      manifest.source.license,
      JSON.stringify(manifest.capabilities),
      JSON.stringify(animations),
      manifest.capabilities.facialExpressions,
      manifest.capabilities.visemes,
      JSON.stringify(manifest),
      hash,
    ],
  );
  const versions = (await manager.query(
    `SELECT content_hash FROM avatar_versions WHERE avatar_id = $1 AND version = $2`,
    [manifest.id, manifest.version],
  )) as Array<{ content_hash: string }>;
  if (versions[0]?.content_hash !== hash)
    throw new Error(
      `System avatar seed conflicts with immutable ${manifest.name} version`,
    );
  await manager.query(
    `UPDATE avatars SET name = $2, current_version = $3, updated_at = now()
     WHERE id = $1`,
    [manifest.id, manifest.name, activeVersion],
  );
}

export interface SeedResult {
  readonly digitalMarketingDomainId: string;
  readonly mounirAvatarId: string;
  readonly digitalMarketingTemplateId: string;
}

export async function seedSystemData(
  dataSource: DataSource,
): Promise<SeedResult> {
  return withTransaction(dataSource, async (manager) => {
    const avatarHash = hashAvatarManifest(MOUNIR_AVATAR_MANIFEST);
    await manager.query(
      `INSERT INTO avatars (id, name, current_version)
       VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`,
      [
        MOUNIR_AVATAR_MANIFEST.id,
        MOUNIR_AVATAR_MANIFEST.name,
        MOUNIR_AVATAR_MANIFEST.version,
      ],
    );
    const avatarRows = (await manager.query(
      `SELECT id, current_version, deleted_at FROM avatars WHERE id = $1`,
      [MOUNIR_AVATAR_MANIFEST.id],
    )) as Array<{
      id: string;
      current_version: string;
      deleted_at: Date | null;
    }>;
    const avatar = avatarRows[0];
    if (!avatar || avatar.deleted_at)
      throw new Error(
        "System avatar seed conflicts with registered Moneer metadata",
      );
    const activeAvatarVersion =
      compareAvatarVersions(
        avatar.current_version,
        MOUNIR_AVATAR_MANIFEST.version,
      ) > 0
        ? avatar.current_version
        : MOUNIR_AVATAR_MANIFEST.version;
    const animations = [
      ...new Set(
        Object.values(MOUNIR_AVATAR_MANIFEST.animations.clipMap).filter(
          (value): value is string => typeof value === "string",
        ),
      ),
    ].sort();
    await manager.query(
      `INSERT INTO avatar_versions (
         avatar_id, name, version, model_path, license, capabilities,
         animations, face_support, viseme_support, manifest, content_hash
       ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9,$10::jsonb,$11)
       ON CONFLICT (avatar_id, version) DO NOTHING`,
      [
        avatar.id,
        MOUNIR_AVATAR_MANIFEST.name,
        MOUNIR_AVATAR_MANIFEST.version,
        MOUNIR_AVATAR_MANIFEST.model.path,
        MOUNIR_AVATAR_MANIFEST.source.license,
        JSON.stringify(MOUNIR_AVATAR_MANIFEST.capabilities),
        JSON.stringify(animations),
        MOUNIR_AVATAR_MANIFEST.capabilities.facialExpressions,
        MOUNIR_AVATAR_MANIFEST.capabilities.visemes,
        JSON.stringify(MOUNIR_AVATAR_MANIFEST),
        avatarHash,
      ],
    );
    const avatarVersions = (await manager.query(
      `SELECT content_hash FROM avatar_versions WHERE avatar_id = $1 AND version = $2`,
      [avatar.id, MOUNIR_AVATAR_MANIFEST.version],
    )) as Array<{ content_hash: string }>;
    if (avatarVersions[0]?.content_hash !== avatarHash)
      throw new Error(
        "System avatar seed conflicts with immutable Moneer version",
      );
    await manager.query(
      `UPDATE avatars
       SET name = $2, current_version = $3, updated_at = now()
       WHERE id = $1`,
      [
        MOUNIR_AVATAR_MANIFEST.id,
        MOUNIR_AVATAR_MANIFEST.name,
        activeAvatarVersion,
      ],
    );
    await seedAdditionalAvatar(manager, MAGHREB_1122_AVATAR_MANIFEST);
    await seedAdditionalAvatar(manager, MRH_RAOUF_AVATAR_MANIFEST);
    await seedAdditionalAvatar(manager, KAI_1122_AVATAR_MANIFEST);
    await seedAdditionalAvatar(manager, LAYLA_HIJAB_AVATAR_MANIFEST);
    await seedAdditionalAvatar(manager, AMARA_AFRICA_AVATAR_MANIFEST);
    await seedAdditionalAvatar(manager, MEI_1122_AVATAR_MANIFEST);
    await seedAdditionalAvatar(manager, EMIRATI_MAN_AVATAR_MANIFEST);
    await seedAdditionalAvatar(manager, EMIRATI_WOMAN_AVATAR_MANIFEST);
    const rows = (await manager.query(
      `
        WITH inserted AS (
          INSERT INTO domains (
            slug, name, description, objectives, constraints, policies,
            responsibilities, targets, default_skill_ids, default_tool_ids,
            version
          )
          VALUES (
            $1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb,
            $7::jsonb, $8::jsonb, '[]'::jsonb, '[]'::jsonb, 1
          )
          ON CONFLICT (slug) WHERE deleted_at IS NULL DO NOTHING
          RETURNING *
        )
        SELECT
          id, slug, name, description, objectives, constraints, policies,
          responsibilities, targets, default_skill_ids, default_tool_ids,
          version, updated_at
        FROM inserted
        UNION ALL
        SELECT
          id, slug, name, description, objectives, constraints, policies,
          responsibilities, targets, default_skill_ids, default_tool_ids,
          version, updated_at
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
        JSON.stringify(MOUNIR_DIGITAL_MARKETING_RESPONSIBILITIES),
        JSON.stringify(MOUNIR_DIGITAL_MARKETING_TARGETS),
      ],
    )) as Array<{
      id: string;
      slug: string;
      name: string;
      description: string;
      objectives: unknown;
      constraints: unknown;
      policies: unknown;
      responsibilities: unknown;
      targets: unknown;
      default_skill_ids: unknown;
      default_tool_ids: unknown;
      version: number;
      updated_at: Date;
    }>;

    let domain = rows[0];
    if (!domain) throw new Error("System domain seed did not return an id");

    if (
      !sameJson(
        domain.responsibilities,
        MOUNIR_DIGITAL_MARKETING_RESPONSIBILITIES,
      ) ||
      !sameJson(domain.targets, MOUNIR_DIGITAL_MARKETING_TARGETS)
    ) {
      const updated = mutationRows<typeof domain>(
        await manager.query(
          `UPDATE domains
           SET responsibilities=$2::jsonb, targets=$3::jsonb,
               version=version+1
           WHERE id=$1
           RETURNING id, slug, name, description, objectives, constraints,
             policies, responsibilities, targets, default_skill_ids,
             default_tool_ids, version, updated_at`,
          [
            domain.id,
            JSON.stringify(MOUNIR_DIGITAL_MARKETING_RESPONSIBILITIES),
            JSON.stringify(MOUNIR_DIGITAL_MARKETING_TARGETS),
          ],
        ),
      );
      domain = updated[0];
      if (!domain)
        throw new Error("System domain operating configuration failed");
    }

    await manager.query(
      `
        INSERT INTO domain_versions (
          domain_id, version, slug, name, description, objectives, constraints,
          policies, responsibilities, targets, default_skill_ids,
          default_tool_ids, created_at
        )
        VALUES (
          $1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb,
          $9::jsonb, $10::jsonb, $11::jsonb, $12::jsonb, $13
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
        JSON.stringify(domain.responsibilities),
        JSON.stringify(domain.targets),
        JSON.stringify(domain.default_skill_ids),
        JSON.stringify(domain.default_tool_ids),
        domain.updated_at,
      ],
    );
    const templateRows = (await manager.query(
      `WITH inserted AS (
         INSERT INTO worker_templates
           (slug, name, description, role, domain_id, avatar_id, voice_id,
            runtime_profile_id, workstation_profile_id)
         VALUES ('digital-marketing-agent', 'Digital Marketing Agent',
                 'Research and prepare evidence-backed marketing campaigns.',
                 'Digital Marketing Agent', $1, $2, 'mounir-professional',
                 'codex-default', 'linux-media')
         ON CONFLICT (slug) WHERE deleted_at IS NULL DO NOTHING
         RETURNING *
       )
       SELECT * FROM inserted
       UNION ALL
       SELECT * FROM worker_templates
       WHERE slug = 'digital-marketing-agent' AND deleted_at IS NULL
       LIMIT 1`,
      [domain.id, avatar.id],
    )) as Array<{
      id: string;
      slug: string;
      name: string;
      description: string;
      role: string;
      domain_id: string;
      avatar_id: string | null;
      voice_id: string | null;
      runtime_profile_id: string;
      workstation_profile_id: string | null;
      default_skill_ids: unknown;
      default_tools: unknown;
      version: number;
      updated_at: Date;
    }>;
    const template = templateRows[0];
    if (!template) throw new Error("System worker template seed failed");
    await manager.query(
      `INSERT INTO worker_template_versions
         (template_id, version, slug, name, description, role, domain_id,
          avatar_id, voice_id, runtime_profile_id, workstation_profile_id,
          default_skill_ids, default_tools, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13::jsonb,$14)
       ON CONFLICT (template_id, version) DO NOTHING`,
      [
        template.id,
        template.version,
        template.slug,
        template.name,
        template.description,
        template.role,
        template.domain_id,
        template.avatar_id,
        template.voice_id,
        template.runtime_profile_id,
        template.workstation_profile_id,
        JSON.stringify(template.default_skill_ids),
        JSON.stringify(template.default_tools),
        template.updated_at,
      ],
    );
    return Object.freeze({
      digitalMarketingDomainId: domain.id,
      mounirAvatarId: avatar.id,
      digitalMarketingTemplateId: template.id,
    });
  });
}
