#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";

const apiOrigin = (
  process.env.WORKFORCE_API_ORIGIN ?? "http://127.0.0.1:3000"
).replace(/\/$/, "");
const workstationOrigin = (
  process.env.WORKSTATION_MANAGER_ORIGIN ?? "http://127.0.0.1:1126"
).replace(/\/$/, "");
const databaseUrl =
  process.env.DATABASE_URL ??
  "postgresql://workforce:workforce@127.0.0.1:15432/workforce";
function localManagerSecret() {
  try {
    return readFileSync(".dev/workstation-manager.secret", "utf8").trim();
  } catch {
    return undefined;
  }
}
const workstationSecret =
  process.env.WORKSTATION_MANAGER_SECRET ?? localManagerSecret();
const operator = "operator-dev-setup";
const slug = "1122-digital-marketing-agent";

async function json(origin, path, init = {}) {
  const response = await fetch(`${origin}${path}`, init);
  const body =
    response.status === 204
      ? undefined
      : await response.json().catch(() => undefined);
  if (!response.ok) {
    const error = new Error(
      body?.message ??
        `${init.method ?? "GET"} ${path} failed (${response.status})`,
    );
    error.status = response.status;
    throw error;
  }
  return body;
}

function api(path, init = {}) {
  return json(apiOrigin, path, {
    ...init,
    headers: {
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...init.headers,
    },
  });
}

function workstation(path, init = {}) {
  if (!workstationSecret)
    throw new Error(
      "WORKSTATION_MANAGER_SECRET is required to provision Moneer's workstation",
    );
  return json(workstationOrigin, path, {
    ...init,
    headers: {
      "x-workstation-manager-token": workstationSecret,
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...init.headers,
    },
  });
}

async function ensureTools(client) {
  const definitions = [
    {
      slug: "browser",
      name: "Browser",
      description: "Navigate and read approved public web sources.",
      permissions: ["browser.navigate", "browser.read"],
    },
    {
      slug: "search",
      name: "Search",
      description: "Search approved public sources for marketing research.",
      permissions: ["search.query"],
    },
  ];
  const tools = [];
  for (const definition of definitions) {
    const result = await client.query(
      `INSERT INTO tools (slug, name, description, version, permissions)
       VALUES ($1, $2, $3, 1, $4::jsonb)
       ON CONFLICT (slug, version) WHERE deleted_at IS NULL
       DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description,
                     permissions = EXCLUDED.permissions
       RETURNING id, slug, permissions`,
      [
        definition.slug,
        definition.name,
        definition.description,
        JSON.stringify(definition.permissions),
      ],
    );
    const tool = result.rows[0];
    tools.push(tool);
    for (const permission of definition.permissions)
      await client.query(
        `INSERT INTO permission_policies (scope, scope_id, permission, effect)
         VALUES ('platform', NULL, $1, 'allow')
         ON CONFLICT (scope, scope_id, permission) DO UPDATE SET effect = 'allow'`,
        [permission],
      );
  }
  return tools;
}

async function ensureWorkstation(client, worker) {
  const existing = await client.query(
    `SELECT id, profile_id FROM workstations
     WHERE worker_id = $1 AND deleted_at IS NULL
     ORDER BY created_at DESC LIMIT 1`,
    [worker.id],
  );
  const workstationId = existing.rows[0]?.id ?? randomUUID();
  let managed;
  try {
    managed = await workstation(`/workstations/${workstationId}`);
  } catch (error) {
    if (error.status !== 404) throw error;
    managed = await workstation("/workstations", {
      method: "POST",
      body: JSON.stringify({
        workstationId,
        workerId: worker.id,
        profileId: worker.workstationProfileId,
        resourceLimits: {
          cpus: 2,
          memoryBytes: 2_147_483_648,
          pids: 256,
          workspaceBytes: 2_147_483_648,
        },
      }),
    });
  }
  if (managed.status !== "running")
    managed = await workstation(`/workstations/${workstationId}/start`, {
      method: "POST",
    });
  await client.query(
    `INSERT INTO workstations
       (id, worker_id, profile_id, status, container_id, workspace_volume, resource_limits)
     VALUES ($1, $2, $3, 'running', $4, $5, $6::jsonb)
     ON CONFLICT (id) DO UPDATE
       SET status = 'running', container_id = EXCLUDED.container_id,
           workspace_volume = EXCLUDED.workspace_volume,
           resource_limits = EXCLUDED.resource_limits,
           stopped_at = NULL, deleted_at = NULL`,
    [
      workstationId,
      worker.id,
      worker.workstationProfileId,
      managed.containerId,
      managed.workspaceVolume,
      JSON.stringify(managed.resourceLimits),
    ],
  );
  return managed;
}

const client = new pg.Client({ connectionString: databaseUrl });
await client.connect();
try {
  const templates = await api("/worker-templates");
  const template = templates.find(
    (item) => item.slug === "digital-marketing-agent",
  );
  if (!template)
    throw new Error("The digital-marketing-agent template is not seeded");
  const tools = await ensureTools(client);
  const skill = await api("/skills/register", {
    method: "POST",
    body: JSON.stringify({
      definitionPath: "digital-marketing/research/SKILL.md",
    }),
  });
  let worker = (await api("/workers")).find((item) => item.slug === slug);
  if (!worker)
    worker = await api("/workers", {
      method: "POST",
      body: JSON.stringify({
        slug,
        name: "Moneer",
        role: template.role,
        description:
          "1122 AI Digital Marketing worker prepared from the digital-marketing-agent template.",
        domainId: template.domainId,
        avatarId: "mounir",
        voiceId: template.voiceId ?? "mounir-professional",
        runtimeProfileId: template.runtimeProfileId,
        workstationProfileId: template.workstationProfileId ?? "linux-media",
      }),
    });
  if (worker.name !== "Moneer")
    worker = await api(`/workers/${worker.id}`, {
      method: "PATCH",
      body: JSON.stringify({ name: "Moneer" }),
    });
  await api(`/workers/${worker.id}/skills/${skill.id}`, { method: "POST" });
  for (const tool of tools)
    await api(`/workers/${worker.id}/tools/${tool.id}`, {
      method: "PUT",
      body: JSON.stringify({
        permissions: tool.permissions,
        operatorId: operator,
      }),
    });
  await ensureWorkstation(client, worker);
  if (worker.status === "draft") {
    await api(`/workers/${worker.id}/recruitment`, {
      method: "POST",
      body: JSON.stringify({
        operatorId: operator,
        templateId: template.slug,
        workerProfileId: "mounir-digital-marketing-v1",
        jobDescription:
          "Research verified market opportunities, prepare evidence-backed campaigns and social content, review analytics, and request approval before publishing.",
      }),
    });
    const readiness = await api(`/workers/${worker.id}/recruitment/readiness`, {
      method: "POST",
      body: JSON.stringify({ operatorId: operator }),
    });
    const failures = readiness.checks.filter(
      ({ status }) => status !== "passed",
    );
    if (failures.length)
      throw new Error(
        `Moneer readiness failed: ${failures.map(({ message }) => message).join("; ")}`,
      );
    worker = (
      await api(`/workers/${worker.id}/recruitment/hire`, {
        method: "POST",
        body: JSON.stringify({ operatorId: operator }),
      })
    ).worker;
  }
  const update = await api(`/workers/${worker.id}/updates`, {
    method: "POST",
    body: JSON.stringify({
      operatorId: operator,
      operatorName: "Development Operator",
    }),
  });
  process.stdout.write(
    `Moneer is prepared (${worker.status}) as ${slug}.\n` +
      `Worker page: http://127.0.0.1:4174/?view=worker&worker=${worker.id}\n` +
      `Moneer update: ${update.message.content}\n`,
  );
} finally {
  await client.end();
}
