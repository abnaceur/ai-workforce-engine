import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createApiApplication } from "../../apps/api/src/application.js";
import {
  initializeDatabase,
  migrateDatabase,
  seedSystemData,
} from "@1122/database";
import { PostgresWorkerRepository } from "@1122/worker-core";
import {
  InMemoryEventBus,
  type AnyDomainEvent,
  type WorkerLifecycleEventType,
} from "@1122/events";
import type {
  Domain,
  DomainVersion,
  LoadedSkill,
  Skill,
  Worker,
} from "@1122/worker-protocol";
import type {
  WorkerTemplate,
  WorkerTemplateVersion,
} from "@1122/worker-templates";
import type { INestApplication } from "@nestjs/common";
import type { DataSource } from "typeorm";
import { io, type Socket } from "socket.io-client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { startTestPostgres, stopTestPostgres } from "../support/postgres.js";

interface ApiResponse<T> {
  readonly status: number;
  readonly body: T;
  readonly requestId: string | null;
}

describe("Worker API with PostgreSQL", () => {
  let app: INestApplication | undefined;
  let dataSource: DataSource | undefined;
  let containerName: string | undefined;
  let baseUrl = "";
  let domainId = "";
  let eventBus: InMemoryEventBus;
  let skillsRoot: string | undefined;
  const publishedEvents: AnyDomainEvent[] = [];
  const realtimeSecret = "realtime-integration-secret-000001";
  const skillDefinition = (
    version = 1,
    description = "Verify sources.",
  ) => `# Research

## Metadata
slug: social-research
name: Social Research
version: ${version}
description: ${description}

## Purpose
Produce verified marketing research.

## Inputs
- A research objective

## Outputs
- A sourced brief

## Constraints
- Do not fabricate facts

## Allowed tools
- browser
- search

## Validation
- Every factual claim has a source

## Failure handling
- Report evidence gaps
`;

  async function writeSkillFixtures(): Promise<void> {
    if (!skillsRoot) throw new Error("skills test root is not initialized");
    await writeFile(
      join(skillsRoot, "research", "SKILL.md"),
      skillDefinition(),
      "utf8",
    );
    await writeFile(
      join(skillsRoot, "research-v2", "SKILL.md"),
      skillDefinition(2, "Verify and rank sources."),
      "utf8",
    );
    await writeFile(
      join(skillsRoot, "invalid", "SKILL.md"),
      "# Invalid skill",
      "utf8",
    );
  }

  async function request<T>(
    path: string,
    init: RequestInit = {},
  ): Promise<ApiResponse<T>> {
    const response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        ...(init.body === undefined
          ? {}
          : { "content-type": "application/json" }),
        ...init.headers,
      },
    });
    const body =
      response.status === 204 ? undefined : ((await response.json()) as T);
    return {
      status: response.status,
      body: body as T,
      requestId: response.headers.get("x-request-id"),
    };
  }

  function validWorker(overrides: Record<string, unknown> = {}): string {
    return JSON.stringify({
      slug: "mounir",
      name: "Mounir",
      role: "Digital Marketing Agent",
      domainId,
      avatarId: "mounir",
      languageCode: "en",
      runtimeProfileId: "codex-default",
      ...overrides,
    });
  }

  async function markReadyToHire(workerId: string): Promise<void> {
    await dataSource?.query(
      `INSERT INTO worker_recruitments
         (worker_id, job_description, status)
       VALUES ($1, 'Integration lifecycle worker', 'ready_to_hire')
       ON CONFLICT (worker_id) DO UPDATE SET status = 'ready_to_hire'`,
      [workerId],
    );
  }

  beforeAll(async () => {
    skillsRoot = await mkdtemp(join(tmpdir(), "workforce-api-skills-"));
    await Promise.all(
      ["research", "research-v2", "invalid"].map((path) =>
        mkdir(join(skillsRoot ?? "", path)),
      ),
    );
    await writeSkillFixtures();
    const postgres = await startTestPostgres();
    containerName = postgres.containerName;
    dataSource = await initializeDatabase({
      url: postgres.connectionString,
      poolSize: 4,
    });
    await migrateDatabase(dataSource);
    domainId = (await seedSystemData(dataSource)).digitalMarketingDomainId;
    eventBus = new InMemoryEventBus();
    eventBus.subscribe("worker.created", (event) => {
      publishedEvents.push(event);
    });
    eventBus.subscribe("worker.provisioning", (event) => {
      publishedEvents.push(event);
    });
    eventBus.subscribe("worker.ready", (event) => {
      publishedEvents.push(event);
    });
    eventBus.subscribe("worker.paused", (event) => {
      publishedEvents.push(event);
    });
    eventBus.subscribe("worker.offline", (event) => {
      publishedEvents.push(event);
    });
    app = await createApiApplication(dataSource, {
      logger: false,
      eventBus,
      realtimeSecret,
      skillsRoot,
    });
    await app.listen(0, "127.0.0.1");
    const address = app.getHttpServer().address() as { port: number };
    baseUrl = `http://127.0.0.1:${address.port}`;
  }, 120_000);

  beforeEach(async () => {
    await dataSource?.query("TRUNCATE TABLE workers CASCADE");
    await dataSource?.query("TRUNCATE TABLE skills CASCADE");
    await dataSource?.query(
      `DELETE FROM domain_versions
       WHERE domain_id IN (
         SELECT id FROM domains WHERE id <> $1
       )`,
      [domainId],
    );
    await dataSource?.query("DELETE FROM domains WHERE id <> $1", [domainId]);
    publishedEvents.length = 0;
    await writeSkillFixtures();
  });

  afterAll(async () => {
    await app?.close();
    if (dataSource?.isInitialized) await dataSource.destroy();
    await stopTestPostgres(containerName);
    if (skillsRoot) await rm(skillsRoot, { recursive: true, force: true });
  });

  it("creates, retrieves, lists, updates, and soft-deletes a worker", async () => {
    const created = await request<Worker>("/workers", {
      method: "POST",
      body: validWorker(),
      headers: { "x-request-id": "worker-create-test" },
    });
    expect(created.status).toBe(201);
    expect(created.requestId).toBe("worker-create-test");
    expect(created.body).toMatchObject({
      slug: "mounir",
      name: "Mounir",
      status: "draft",
      domainId,
      avatarId: "mounir",
    });

    const retrieved = await request<Worker>(`/workers/${created.body.id}`);
    expect(retrieved.status).toBe(200);
    expect(retrieved.body).toEqual(created.body);

    const list = await request<Worker[]>("/workers");
    expect(list.status).toBe(200);
    expect(list.body.map(({ id }) => id)).toEqual([created.body.id]);

    const updated = await request<Worker>(`/workers/${created.body.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        name: "Mounir 1122",
        description: "Reference production worker",
        avatarId: null,
        languageCode: "ar-AE",
      }),
    });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({
      name: "Mounir 1122",
      description: "Reference production worker",
      languageCode: "ar-AE",
    });
    expect(updated.body).not.toHaveProperty("avatarId");

    const removed = await request<void>(`/workers/${created.body.id}`, {
      method: "DELETE",
    });
    expect(removed.status).toBe(204);
    expect((await request(`/workers/${created.body.id}`)).status).toBe(404);
    expect((await request<Worker[]>("/workers")).body).toEqual([]);
    const deleteEvents = (await dataSource?.query(
      "SELECT type, payload FROM worker_events WHERE worker_id = $1 ORDER BY sequence",
      [created.body.id],
    )) as Array<{ type: string; payload: { from: string; to: string } }>;
    expect(deleteEvents).toEqual([
      {
        type: "worker.created",
        payload: {
          schemaVersion: 1,
          workerId: created.body.id,
          status: "draft",
        },
      },
      {
        type: "worker.offline",
        payload: {
          schemaVersion: 1,
          workerId: created.body.id,
          from: "draft",
          to: "offline",
        },
      },
    ]);
  });

  it("activates, pauses, and resumes a worker", async () => {
    const created = await request<Worker>("/workers", {
      method: "POST",
      body: validWorker(),
    });

    const blocked = await request<Worker>(
      `/workers/${created.body.id}/activate`,
      { method: "POST" },
    );
    expect(blocked).toMatchObject({
      status: 409,
      body: { code: "WORKER_NOT_READY" },
    });
    await markReadyToHire(created.body.id);

    const activated = await request<Worker>(
      `/workers/${created.body.id}/activate`,
      { method: "POST" },
    );
    expect(activated).toMatchObject({ status: 200, body: { status: "ready" } });

    const paused = await request<Worker>(`/workers/${created.body.id}/pause`, {
      method: "POST",
    });
    expect(paused).toMatchObject({ status: 200, body: { status: "paused" } });

    const resumed = await request<Worker>(
      `/workers/${created.body.id}/resume`,
      {
        method: "POST",
      },
    );
    expect(resumed).toMatchObject({ status: 200, body: { status: "ready" } });

    const events = (await dataSource?.query(
      `SELECT type, payload FROM worker_events
       WHERE worker_id = $1 ORDER BY sequence`,
      [created.body.id],
    )) as Array<{
      type: string;
      payload: { schemaVersion: number; from: string; to: string };
    }>;
    expect(events).toEqual([
      {
        type: "worker.created",
        payload: {
          schemaVersion: 1,
          workerId: created.body.id,
          status: "draft",
        },
      },
      {
        type: "worker.provisioning",
        payload: {
          schemaVersion: 1,
          workerId: created.body.id,
          from: "draft",
          to: "provisioning",
        },
      },
      {
        type: "worker.ready",
        payload: {
          schemaVersion: 1,
          workerId: created.body.id,
          from: "provisioning",
          to: "ready",
        },
      },
      {
        type: "worker.paused",
        payload: {
          schemaVersion: 1,
          workerId: created.body.id,
          from: "ready",
          to: "paused",
        },
      },
      {
        type: "worker.ready",
        payload: {
          schemaVersion: 1,
          workerId: created.body.id,
          from: "paused",
          to: "ready",
        },
      },
    ]);
    expect(
      publishedEvents.map(({ id, sequence, type }) => ({ id, sequence, type })),
    ).toEqual(
      (
        (await dataSource?.query(
          `SELECT id, sequence, type FROM worker_events
           WHERE worker_id = $1 ORDER BY sequence`,
          [created.body.id],
        )) as Array<{ id: string; sequence: string; type: string }>
      ).map(({ id, sequence, type }) => ({ id, sequence, type })),
    );
  });

  it("serializes concurrent transitions and emits one winning event", async () => {
    const created = await request<Worker>("/workers", {
      method: "POST",
      body: validWorker(),
    });
    await markReadyToHire(created.body.id);
    await request(`/workers/${created.body.id}/activate`, { method: "POST" });

    const results = await Promise.all([
      request(`/workers/${created.body.id}/pause`, { method: "POST" }),
      request(`/workers/${created.body.id}/pause`, { method: "POST" }),
    ]);
    expect(results.map(({ status }) => status).sort()).toEqual([200, 409]);

    const rows = (await dataSource?.query(
      "SELECT id FROM worker_events WHERE worker_id = $1 AND type = 'worker.paused'",
      [created.body.id],
    )) as unknown[];
    expect(rows).toHaveLength(1);
  });

  it("rolls back the status update when event persistence fails", async () => {
    const created = await request<Worker>("/workers", {
      method: "POST",
      body: validWorker(),
    });
    if (!dataSource) throw new Error("test database is not initialized");
    const repository = new PostgresWorkerRepository(dataSource);

    await expect(
      repository.transitionStatus(
        created.body.id,
        "draft",
        "provisioning",
        "" as WorkerLifecycleEventType,
      ),
    ).rejects.toMatchObject({ code: "23514" });

    const worker = await request<Worker>(`/workers/${created.body.id}`);
    expect(worker.body.status).toBe("draft");
    const rows = (await dataSource.query(
      "SELECT id FROM worker_events WHERE worker_id = $1",
      [created.body.id],
    )) as unknown[];
    expect(rows).toHaveLength(1);
  });

  it("authenticates, broadcasts, deduplicates, and replays for simultaneous subscribers", async () => {
    const connect = (token: string): Promise<Socket> =>
      new Promise((resolve, reject) => {
        const socket = io(baseUrl, {
          transports: ["websocket"],
          auth: { token },
          reconnection: false,
        });
        socket.once("connect", () => resolve(socket));
        socket.once("connect_error", reject);
      });
    const subscribe = (
      socket: Socket,
      channel: string,
      afterSequence?: string,
    ): Promise<{ ok: boolean; replayed: number }> =>
      new Promise((resolve) =>
        socket.emit("subscribe", { channel, afterSequence }, resolve),
      );

    const unauthorized = io(baseUrl, {
      transports: ["websocket"],
      auth: { token: "wrong" },
      reconnection: false,
    });
    const unauthorizedError = await new Promise<Error & { data?: unknown }>(
      (resolve) => unauthorized.once("connect_error", resolve),
    );
    expect(unauthorizedError.message).toBe("unauthorized");
    unauthorized.disconnect();

    const created = await request<Worker>("/workers", {
      method: "POST",
      body: validWorker(),
    });
    await markReadyToHire(created.body.id);
    const channel = `worker:${created.body.id}`;
    const first = await connect(realtimeSecret);
    const second = await connect(realtimeSecret);
    const firstEvents: Array<{ id: string; sequence?: string; type: string }> =
      [];
    const secondEvents: Array<{ id: string; sequence?: string; type: string }> =
      [];
    first.on("domain-event", (event) => firstEvents.push(event));
    second.on("domain-event", (event) => secondEvents.push(event));
    expect(await subscribe(first, "worker:not-a-uuid")).toEqual({
      ok: false,
      replayed: 0,
      error: "invalid_channel",
    });
    expect(await subscribe(first, channel)).toEqual({ ok: true, replayed: 0 });
    expect(await subscribe(second, channel)).toEqual({ ok: true, replayed: 0 });

    await request(`/workers/${created.body.id}/activate`, { method: "POST" });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(firstEvents.map(({ type }) => type)).toEqual([
      "worker.provisioning",
      "worker.ready",
    ]);
    expect(secondEvents.map(({ type }) => type)).toEqual([
      "worker.provisioning",
      "worker.ready",
    ]);

    const readyEvent = publishedEvents.find(
      ({ type }) => type === "worker.ready",
    );
    if (!readyEvent?.sequence) throw new Error("ready event was not published");
    await eventBus.publish(readyEvent);
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(firstEvents).toHaveLength(2);

    second.disconnect();
    await request(`/workers/${created.body.id}/pause`, { method: "POST" });
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(firstEvents.at(-1)?.type).toBe("worker.paused");

    const reconnected = await connect(realtimeSecret);
    const replayed: Array<{ type: string }> = [];
    reconnected.on("domain-event", (event) => replayed.push(event));
    expect(await subscribe(reconnected, channel, readyEvent.sequence)).toEqual({
      ok: true,
      replayed: 1,
    });
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(replayed.map(({ type }) => type)).toEqual(["worker.paused"]);

    first.disconnect();
    reconnected.disconnect();
  });

  it("rejects invalid, duplicate, conflicting, and missing workers", async () => {
    const invalid = await request("/workers", {
      method: "POST",
      body: validWorker({
        slug: "Not Valid",
        avatarId: "../../secret",
        unexpected: true,
      }),
    });
    expect(invalid.status).toBe(400);

    const invalidDomain = await request("/workers", {
      method: "POST",
      body: validWorker({ domainId: randomUUID() }),
    });
    expect(invalidDomain.status).toBe(400);

    const invalidAvatar = await request("/workers", {
      method: "POST",
      body: validWorker({ avatarId: "missing-avatar" }),
    });
    expect(invalidAvatar.status).toBe(400);

    const created = await request<Worker>("/workers", {
      method: "POST",
      body: validWorker(),
    });
    const duplicate = await request("/workers", {
      method: "POST",
      body: validWorker({ name: "Duplicate" }),
    });
    expect(duplicate.status).toBe(409);

    const invalidTransition = await request(
      `/workers/${created.body.id}/resume`,
      { method: "POST" },
    );
    expect(invalidTransition.status).toBe(409);

    const missingId = randomUUID();
    expect((await request(`/workers/${missingId}`)).status).toBe(404);
    expect(
      (
        await request(`/workers/${missingId}`, {
          method: "PATCH",
          body: JSON.stringify({ name: "Missing" }),
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await request(`/workers/${missingId}`, {
          method: "DELETE",
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await request(`/workers/${created.body.id}`, {
          method: "PATCH",
          body: JSON.stringify({}),
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(`/workers/${created.body.id}`, {
          method: "PATCH",
          body: JSON.stringify({ languageCode: "ar-SA" }),
        })
      ).status,
    ).toBe(400);
  });

  it("creates, versions, lists, retrieves, and soft-deletes a domain", async () => {
    const skillId = randomUUID();
    const toolId = randomUUID();
    const created = await request<Domain>("/domains", {
      method: "POST",
      body: JSON.stringify({
        slug: "research",
        name: "Research",
        description: "Evidence-based research",
        objectives: ["Find reliable sources"],
        constraints: ["Do not fabricate facts"],
        policies: ["Cite sources"],
        responsibilities: ["Collect evidence", "Rank findings"],
        targets: [
          { metric: "research-briefs", value: 2, period: "day", enabled: true },
        ],
        defaultSkillIds: [skillId],
        defaultToolIds: [toolId],
      }),
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      slug: "research",
      version: 1,
      objectives: ["Find reliable sources"],
      defaultSkillIds: [skillId],
      defaultToolIds: [toolId],
      responsibilities: ["Collect evidence", "Rank findings"],
      targets: [
        { metric: "research-briefs", value: 2, period: "day", enabled: true },
      ],
    });

    expect((await request<Domain>(`/domains/${created.body.id}`)).body).toEqual(
      created.body,
    );
    const listed = await request<Domain[]>("/domains");
    expect(listed.body.map(({ slug }) => slug)).toEqual([
      "digital-marketing",
      "research",
    ]);

    const updated = await request<Domain>(`/domains/${created.body.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        version: 1,
        name: "Applied Research",
        objectives: ["Produce verified findings"],
        targets: [
          {
            metric: "research-briefs",
            value: 5,
            period: "week",
            enabled: true,
          },
        ],
      }),
    });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({
      name: "Applied Research",
      version: 2,
      objectives: ["Produce verified findings"],
      targets: [
        { metric: "research-briefs", value: 5, period: "week", enabled: true },
      ],
    });

    const versions = await request<DomainVersion[]>(
      `/domains/${created.body.id}/versions`,
    );
    expect(versions.status).toBe(200);
    expect(versions.body).toHaveLength(2);
    expect(
      versions.body.map(({ version, name, objectives, targets }) => ({
        version,
        name,
        objectives,
        targets,
      })),
    ).toEqual([
      {
        version: 1,
        name: "Research",
        objectives: ["Find reliable sources"],
        targets: [
          { metric: "research-briefs", value: 2, period: "day", enabled: true },
        ],
      },
      {
        version: 2,
        name: "Applied Research",
        objectives: ["Produce verified findings"],
        targets: [
          {
            metric: "research-briefs",
            value: 5,
            period: "week",
            enabled: true,
          },
        ],
      },
    ]);

    const stale = await request(`/domains/${created.body.id}`, {
      method: "PATCH",
      body: JSON.stringify({ version: 1, name: "Lost Update" }),
    });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ code: "DOMAIN_VERSION_CONFLICT" });

    expect(
      (
        await request("/domains", {
          method: "POST",
          body: JSON.stringify({
            slug: "research",
            name: "Duplicate",
            description: "Must fail",
          }),
        })
      ).status,
    ).toBe(409);

    expect(
      (
        await request(`/domains/${created.body.id}`, {
          method: "DELETE",
        })
      ).status,
    ).toBe(204);
    expect((await request(`/domains/${created.body.id}`)).status).toBe(404);
    expect((await request(`/domains/${created.body.id}/versions`)).status).toBe(
      200,
    );
  });

  it("validates domains and protects worker-domain references", async () => {
    expect(
      (
        await request("/domains", {
          method: "POST",
          body: JSON.stringify({
            slug: "Not Valid",
            name: "",
            description: "Invalid",
            objectives: [""],
            unexpected: true,
          }),
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await request("/domains", {
          method: "POST",
          body: JSON.stringify({
            slug: "invalid-targets",
            name: "Invalid targets",
            description: "Invalid operating configuration",
            targets: [
              { metric: "briefs", value: 0, period: "year", enabled: true },
              { metric: "briefs", value: 1, period: "day", enabled: true },
            ],
          }),
        })
      ).status,
    ).toBe(400);

    const created = await request<Domain>("/domains", {
      method: "POST",
      body: JSON.stringify({
        slug: "support",
        name: "Support",
        description: "Customer support",
      }),
    });
    const worker = await request<Worker>("/workers", {
      method: "POST",
      body: validWorker({ slug: "support-worker", domainId: created.body.id }),
    });
    expect(worker.status).toBe(201);

    const inUse = await request(`/domains/${created.body.id}`, {
      method: "DELETE",
    });
    expect(inUse.status).toBe(409);
    expect(inUse.body).toMatchObject({ code: "DOMAIN_IN_USE" });

    await request(`/workers/${worker.body.id}`, { method: "DELETE" });
    expect(
      (
        await request(`/domains/${created.body.id}`, {
          method: "DELETE",
        })
      ).status,
    ).toBe(204);

    const inactiveReference = await request("/workers", {
      method: "POST",
      body: validWorker({ slug: "inactive-domain", domainId: created.body.id }),
    });
    expect(inactiveReference.status).toBe(400);
    expect(inactiveReference.body).toMatchObject({
      code: "INVALID_WORKER_REFERENCE",
    });

    const activeWorker = await request<Worker>("/workers", {
      method: "POST",
      body: validWorker(),
    });
    const inactiveUpdate = await request(`/workers/${activeWorker.body.id}`, {
      method: "PATCH",
      body: JSON.stringify({ domainId: created.body.id }),
    });
    expect(inactiveUpdate.status).toBe(400);
    expect(inactiveUpdate.body).toMatchObject({
      code: "INVALID_WORKER_REFERENCE",
    });

    expect(
      (
        await request(`/domains/${randomUUID()}`, {
          method: "PATCH",
          body: JSON.stringify({ version: 1, name: "Missing" }),
        })
      ).status,
    ).toBe(404);
    expect((await request(`/domains/${randomUUID()}`)).status).toBe(404);
  });

  it("registers immutable skill versions from SKILL.md files", async () => {
    const registered = await request<LoadedSkill>("/skills/register", {
      method: "POST",
      body: JSON.stringify({ definitionPath: "research/SKILL.md" }),
    });
    expect(registered.status).toBe(201);
    expect(registered.body).toMatchObject({
      slug: "social-research",
      version: 1,
      definitionPath: "research/SKILL.md",
      allowedTools: ["browser", "search"],
      definition: {
        purpose: "Produce verified marketing research.",
        failureHandling: ["Report evidence gaps"],
      },
    });
    expect(registered.body.contentHash).toMatch(/^[a-f0-9]{64}$/);

    const idempotent = await request<LoadedSkill>("/skills/register", {
      method: "POST",
      body: JSON.stringify({ definitionPath: "research/SKILL.md" }),
    });
    expect(idempotent.body.id).toBe(registered.body.id);

    if (!skillsRoot) throw new Error("skills test root is not initialized");
    await writeFile(
      join(skillsRoot, "research", "SKILL.md"),
      skillDefinition(1, "Changed without a version bump."),
      "utf8",
    );
    const conflict = await request("/skills/register", {
      method: "POST",
      body: JSON.stringify({ definitionPath: "research/SKILL.md" }),
    });
    expect(conflict.status).toBe(409);
    expect(conflict.body).toMatchObject({ code: "SKILL_VERSION_CONFLICT" });
    expect(
      (await request<LoadedSkill>(`/skills/${registered.body.id}`)).body
        .definition.description,
    ).toBe("Verify sources.");

    const second = await request<LoadedSkill>("/skills/register", {
      method: "POST",
      body: JSON.stringify({ definitionPath: "research-v2/SKILL.md" }),
    });
    expect(second.body).toMatchObject({ slug: "social-research", version: 2 });

    const list = await request<Skill[]>("/skills");
    expect(list.body.map(({ id, version }) => ({ id, version }))).toEqual([
      { id: second.body.id, version: 2 },
      { id: registered.body.id, version: 1 },
    ]);
    expect((await request(`/skills/${registered.body.id}`)).status).toBe(200);
    expect((await request(`/skills/${randomUUID()}`)).status).toBe(404);
  });

  it("assigns many versioned skills to a worker idempotently", async () => {
    const skill = await request<LoadedSkill>("/skills/register", {
      method: "POST",
      body: JSON.stringify({ definitionPath: "research/SKILL.md" }),
    });
    const worker = await request<Worker>("/workers", {
      method: "POST",
      body: validWorker(),
    });
    const assignmentPath = `/workers/${worker.body.id}/skills/${skill.body.id}`;
    expect((await request(assignmentPath, { method: "POST" })).status).toBe(
      204,
    );
    expect((await request(assignmentPath, { method: "POST" })).status).toBe(
      204,
    );
    const assigned = await request<Skill[]>(
      `/workers/${worker.body.id}/skills`,
    );
    expect(assigned.body.map(({ id }) => id)).toEqual([skill.body.id]);

    expect((await request(assignmentPath, { method: "DELETE" })).status).toBe(
      204,
    );
    expect((await request(assignmentPath, { method: "DELETE" })).status).toBe(
      204,
    );
    expect(
      (await request<Skill[]>(`/workers/${worker.body.id}/skills`)).body,
    ).toEqual([]);

    expect(
      (
        await request(`/workers/${randomUUID()}/skills/${skill.body.id}`, {
          method: "POST",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(`/workers/${worker.body.id}/skills/${randomUUID()}`, {
          method: "POST",
        })
      ).status,
    ).toBe(400);
  });

  it("returns a bounded worker operator detail snapshot from persisted records", async () => {
    const skill = await request<LoadedSkill>("/skills/register", {
      method: "POST",
      body: JSON.stringify({ definitionPath: "research/SKILL.md" }),
    });
    const worker = await request<Worker>("/workers", {
      method: "POST",
      body: validWorker({ workstationProfileId: "linux-media" }),
    });
    await request(`/workers/${worker.body.id}/skills/${skill.body.id}`, {
      method: "POST",
    });
    const tools = (await dataSource?.query(
      `INSERT INTO tools (slug, name, description, permissions, input_schema)
       VALUES ('browser', 'Browser', 'Controlled browser',
               '["browser.navigate"]'::jsonb, '{}'::jsonb)
       RETURNING id`,
    )) as Array<{ id: string }>;
    const toolId = tools[0]?.id ?? "";
    await dataSource?.query(
      `INSERT INTO worker_tools (worker_id, tool_id, permissions)
       VALUES ($1, $2, '["browser.navigate"]'::jsonb)`,
      [worker.body.id, toolId],
    );
    const tasks = (await dataSource?.query(
      `INSERT INTO tasks (worker_id, title, objective, priority)
       VALUES ($1, 'Research AI trends', 'Find verified opportunities', 80)
       RETURNING id`,
      [worker.body.id],
    )) as Array<{ id: string }>;
    await dataSource?.query(
      `INSERT INTO memory_entries
         (worker_id, task_id, class, source, content, importance, tags)
       VALUES ($1, $2, 'domain_knowledge', 'brand-guide',
               'Use evidence-backed claims.', 0.9, ARRAY['brand'])`,
      [worker.body.id, tasks[0]?.id],
    );
    await dataSource?.query(
      `INSERT INTO workstations
         (worker_id, profile_id, status, resource_limits)
       VALUES ($1, 'linux-media', 'ready', '{"cpus":2}'::jsonb)`,
      [worker.body.id],
    );
    await dataSource?.query(
      `UPDATE tasks SET status = 'running' WHERE id = $1`,
      [tasks[0]?.id],
    );
    await dataSource?.query(
      `INSERT INTO workspace_files
         (worker_id, task_id, path, creator_type, creator_id, source,
          media_type, size_bytes, sha256)
       VALUES ($1::uuid, $2, '/workspace/output/research.md', 'worker', $1::text,
               'task-output', 'text/markdown', 120, $3)`,
      [worker.body.id, tasks[0]?.id, "a".repeat(64)],
    );
    await dataSource?.query(
      `INSERT INTO audit_logs
         (actor_type, actor_id, worker_id, task_id, action, resource_type,
          resource_id, result, created_at)
       VALUES
         ('worker', $1::text, $1::uuid, $2, 'tool.execute', 'tool', 'shell.execute',
          'success', now() - interval '1 minute'),
         ('worker', $1::text, $1::uuid, $2, 'tool.execute', 'tool', 'browser.open',
          'success', now())`,
      [worker.body.id, tasks[0]?.id],
    );
    await dataSource?.query(
      `INSERT INTO meeting_sessions
         (worker_id, provider, external_meeting_id, objective, status)
       VALUES ($1, 'jitsi', 'campaign-room', 'Campaign review', 'scheduled')`,
      [worker.body.id],
    );

    const detail = await request<{
      worker: Worker;
      domain: Domain;
      tasks: Array<{ title: string }>;
      skills: Skill[];
      tools: Array<{ slug: string; assignedPermissions: string[] }>;
      memory: Array<{ class: string; content: string }>;
      workstations: Array<{ profileId: string; status: string }>;
      workstationInspection: {
        mode: string;
        remoteControlAvailable: boolean;
        currentApplication: string;
        currentTask: { id: string };
        browser: { active: boolean; lastAction: string };
        terminal: { active: boolean; lastAction: string };
        recentFiles: Array<{ path: string; source: string }>;
        activity: Array<{ toolName: string; channel: string }>;
      };
      meetings: Array<{ provider: string; objective: string }>;
      activity: Array<{ type: string; sequence: string }>;
    }>(`/workers/${worker.body.id}/detail`);

    expect(detail.status).toBe(200);
    expect(detail.body.worker.id).toBe(worker.body.id);
    expect(detail.body.domain.id).toBe(domainId);
    expect(detail.body.tasks).toEqual([
      expect.objectContaining({ title: "Research AI trends" }),
    ]);
    expect(detail.body.skills.map(({ id }) => id)).toEqual([skill.body.id]);
    expect(detail.body.tools).toEqual([
      expect.objectContaining({
        slug: "browser",
        assignedPermissions: ["browser.navigate"],
      }),
    ]);
    expect(detail.body.memory).toEqual([
      expect.objectContaining({
        class: "domain_knowledge",
        content: "Use evidence-backed claims.",
      }),
    ]);
    expect(detail.body.workstations).toEqual([
      expect.objectContaining({ profileId: "linux-media", status: "ready" }),
    ]);
    expect(detail.body.workstationInspection).toMatchObject({
      mode: "read_only",
      remoteControlAvailable: false,
      currentApplication: "Browser",
      currentTask: { id: tasks[0]?.id },
      browser: { active: true, lastAction: "browser.open" },
      terminal: { active: true, lastAction: "shell.execute" },
      recentFiles: [
        {
          path: "/workspace/output/research.md",
          source: "task-output",
        },
      ],
    });
    expect(detail.body.workstationInspection.activity).toEqual([
      expect.objectContaining({ toolName: "browser.open", channel: "browser" }),
      expect.objectContaining({
        toolName: "shell.execute",
        channel: "terminal",
      }),
    ]);
    expect(detail.body.meetings).toEqual([
      expect.objectContaining({
        provider: "jitsi",
        objective: "Campaign review",
      }),
    ]);
    expect(detail.body.activity[0]).toMatchObject({
      type: "worker.created",
      sequence: expect.any(String),
    });
    expect((await request(`/workers/${randomUUID()}/detail`)).status).toBe(404);
    expect((await request("/workers/not-a-uuid/detail")).status).toBe(400);
  });

  it("lists creation assets and persists audited least-privilege tool configuration", async () => {
    const worker = await request<Worker>("/workers", {
      method: "POST",
      body: validWorker({ slug: "wizard-worker" }),
    });
    const tools = (await dataSource?.query(
      `INSERT INTO tools
         (slug, name, description, permissions, input_schema)
       VALUES ('filesystem', 'Filesystem', 'Bounded filesystem access',
               '["filesystem.read","filesystem.write"]'::jsonb,
               '{}'::jsonb)
       RETURNING id`,
    )) as Array<{ id: string }>;
    const toolId = tools[0]?.id ?? "";

    const catalog = await request<{
      avatars: Array<{ id: string; version: string; license: string }>;
      tools: Array<{ id: string; permissions: string[] }>;
    }>("/worker-creation/catalog");
    expect(catalog.status).toBe(200);
    expect(catalog.body.avatars).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "mounir", license: expect.any(String) }),
        expect.objectContaining({ id: "kai-1122", license: "MIT" }),
        expect.objectContaining({ id: "layla-hijab", license: "MIT" }),
        expect.objectContaining({ id: "amara-africa", license: "MIT" }),
        expect.objectContaining({ id: "mei-1122", license: "MIT" }),
        expect.objectContaining({ id: "emirati-man", license: "MIT" }),
        expect.objectContaining({ id: "emirati-woman", license: "MIT" }),
      ]),
    );
    expect(catalog.body.avatars).toContainEqual(
      expect.objectContaining({
        id: "maghreb-1122",
        license: "MIT",
      }),
    );
    expect(catalog.body.avatars).toContainEqual(
      expect.objectContaining({ id: "mrh-raouf", license: "MIT" }),
    );
    expect(catalog.body.tools).toContainEqual(
      expect.objectContaining({
        id: toolId,
        permissions: ["filesystem.read", "filesystem.write"],
      }),
    );

    const configured = await request<{ id: string }>(
      `/workers/${worker.body.id}/tools/${toolId}`,
      {
        method: "PUT",
        body: JSON.stringify({
          permissions: ["filesystem.read"],
          operatorId: "operator-integration",
        }),
      },
    );
    expect(configured).toMatchObject({ status: 200, body: { id: toolId } });
    expect(
      await dataSource?.query(
        `SELECT permissions FROM worker_tools
         WHERE worker_id = $1 AND tool_id = $2`,
        [worker.body.id, toolId],
      ),
    ).toEqual([{ permissions: ["filesystem.read"] }]);
    expect(
      await dataSource?.query(
        `SELECT permission, effect FROM permission_policies
         WHERE scope = 'worker' AND scope_id = $1 ORDER BY permission`,
        [worker.body.id],
      ),
    ).toEqual([{ permission: "filesystem.read", effect: "allow" }]);
    expect(
      await dataSource?.query(
        `SELECT actor_type, actor_id, action, result, metadata
         FROM audit_logs WHERE worker_id = $1`,
        [worker.body.id],
      ),
    ).toEqual([
      {
        actor_type: "operator",
        actor_id: "operator-integration",
        action: "worker.tool.configure",
        result: "success",
        metadata: {
          tool: "filesystem",
          permissions: ["filesystem.read"],
        },
      },
    ]);

    const escalation = await request(
      `/workers/${worker.body.id}/tools/${toolId}`,
      {
        method: "PUT",
        body: JSON.stringify({
          permissions: ["shell.execute"],
          operatorId: "operator-integration",
        }),
      },
    );
    expect(escalation.status).toBe(400);
    expect(
      await dataSource?.query(
        `SELECT permissions FROM worker_tools
         WHERE worker_id = $1 AND tool_id = $2`,
        [worker.body.id, toolId],
      ),
    ).toEqual([{ permissions: ["filesystem.read"] }]);
    expect(
      await dataSource?.query(
        `SELECT result, metadata FROM audit_logs
         WHERE worker_id = $1 ORDER BY created_at, id`,
        [worker.body.id],
      ),
    ).toEqual([
      {
        result: "success",
        metadata: {
          tool: "filesystem",
          permissions: ["filesystem.read"],
        },
      },
      {
        result: "denied",
        metadata: { reason: "UNDECLARED_PERMISSION" },
      },
    ]);
    expect(
      (
        await request(`/workers/${randomUUID()}/tools/${toolId}`, {
          method: "PUT",
          body: JSON.stringify({
            permissions: ["filesystem.read"],
            operatorId: "operator-integration",
          }),
        })
      ).status,
    ).toBe(404);
  });

  it("generates a worker SSH identity and persists remote report access", async () => {
    const worker = await request<Worker>("/workers", {
      method: "POST",
      body: validWorker({ slug: "remote-report-worker" }),
    });
    const path = `/workers/${worker.body.id}/remote-server`;

    expect(await request(path)).toMatchObject({
      status: 200,
      body: { configured: false },
    });
    const identity = await request<{
      configured: boolean;
      publicKey: string;
    }>(`${path}/ssh-key`, {
      method: "POST",
      body: JSON.stringify({ operatorId: "operator-remote" }),
    });
    expect(identity).toMatchObject({
      status: 201,
      body: {
        configured: false,
        publicKey: expect.stringMatching(/^ssh-ed25519 /u),
      },
    });
    expect(JSON.stringify(identity.body)).not.toContain("PRIVATE KEY");

    const configured = await request<{
      configured: boolean;
      publicKey: string;
      host: string;
      username: string;
      reportPath: string;
    }>(path, {
      method: "PUT",
      body: JSON.stringify({
        host: "203.0.113.42",
        username: "worker_reports",
        reportPath: "/srv/reports/latest.json",
        operatorId: "operator-remote",
      }),
    });
    expect(configured).toMatchObject({
      status: 200,
      body: {
        configured: true,
        publicKey: identity.body.publicKey,
        host: "203.0.113.42",
        username: "worker_reports",
        reportPath: "/srv/reports/latest.json",
      },
    });
    expect(await request(path)).toMatchObject({
      status: 200,
      body: configured.body,
    });
    expect(
      await dataSource?.query(
        `SELECT private_key_pem LIKE '-----BEGIN PRIVATE KEY-----%' AS valid
         FROM worker_remote_servers WHERE worker_id = $1`,
        [worker.body.id],
      ),
    ).toEqual([{ valid: true }]);
    expect(
      await dataSource?.query(
        `SELECT action, result FROM audit_logs
         WHERE worker_id = $1 ORDER BY created_at, id`,
        [worker.body.id],
      ),
    ).toEqual([
      { action: "worker.remote-ssh-key.generate", result: "success" },
      { action: "worker.remote-server.configure", result: "success" },
    ]);

    expect(
      (
        await request(path, {
          method: "PUT",
          body: JSON.stringify({
            host: "reports.example.com",
            username: "worker_reports",
            reportPath: "/srv/reports/latest.json",
            operatorId: "operator-remote",
          }),
        })
      ).status,
    ).toBe(400);
    expect(
      (await request(`/workers/${randomUUID()}/remote-server`)).status,
    ).toBe(404);
  });

  it("blocks hiring until persisted recruitment readiness passes", async () => {
    const worker = await request<Worker>("/workers", {
      method: "POST",
      body: validWorker({
        slug: "recruitment-candidate",
        workstationProfileId: "linux-recruitment",
      }),
    });
    const started = await request<{
      status: string;
      jobDescription: string;
    }>(`/workers/${worker.body.id}/recruitment`, {
      method: "POST",
      body: JSON.stringify({
        jobDescription: "Research and validate market opportunities",
        workerProfileId: "research-agent",
        operatorId: "operator-recruitment",
      }),
    });
    expect(started).toMatchObject({
      status: 201,
      body: {
        status: "draft",
        jobDescription: "Research and validate market opportunities",
      },
    });
    expect(
      (
        await request(`/workers/${worker.body.id}/activate`, {
          method: "POST",
        })
      ).body,
    ).toMatchObject({ code: "WORKER_NOT_READY" });

    const failed = await request<{
      status: string;
      checks: Array<{ name: string; status: string }>;
    }>(`/workers/${worker.body.id}/recruitment/readiness`, {
      method: "POST",
      body: JSON.stringify({ operatorId: "operator-recruitment" }),
    });
    expect(failed.body.status).toBe("readiness_failed");
    expect(
      failed.body.checks
        .filter(({ status }) => status === "failed")
        .map(({ name }) => name),
    ).toEqual(["permissions", "skills", "tools", "workstation"]);

    const skill = await request<LoadedSkill>("/skills/register", {
      method: "POST",
      body: JSON.stringify({ definitionPath: "research/SKILL.md" }),
    });
    await request(`/workers/${worker.body.id}/skills/${skill.body.id}`, {
      method: "POST",
    });
    const tools = (await dataSource?.query(
      `INSERT INTO tools
         (slug, name, description, permissions, input_schema)
       VALUES ('recruitment-browser', 'Recruitment Browser', 'Browser',
               '["browser.navigate"]'::jsonb, '{}'::jsonb)
       RETURNING id`,
    )) as Array<{ id: string }>;
    const toolId = tools[0]?.id ?? "";
    await request(`/workers/${worker.body.id}/tools/${toolId}`, {
      method: "PUT",
      body: JSON.stringify({
        permissions: ["browser.navigate"],
        operatorId: "operator-recruitment",
      }),
    });
    await dataSource?.query(
      `INSERT INTO permission_policies
         (scope, scope_id, permission, effect)
       VALUES ('platform', NULL, 'browser.navigate', 'allow')
       ON CONFLICT (scope, scope_id, permission)
       DO UPDATE SET effect = 'allow'`,
    );
    await dataSource?.query(
      `INSERT INTO workstations (worker_id, profile_id, status)
       VALUES ($1, 'linux-recruitment', 'ready')`,
      [worker.body.id],
    );

    const ready = await request<{
      status: string;
      checks: Array<{ status: string }>;
    }>(`/workers/${worker.body.id}/recruitment/readiness`, {
      method: "POST",
      body: JSON.stringify({ operatorId: "operator-recruitment" }),
    });
    expect(ready.body.status).toBe("ready_to_hire");
    expect(ready.body.checks).toHaveLength(8);
    expect(ready.body.checks.every(({ status }) => status === "passed")).toBe(
      true,
    );

    const hired = await request<{
      recruitment: { status: string; hiredAt: string };
      worker: Worker;
    }>(`/workers/${worker.body.id}/recruitment/hire`, {
      method: "POST",
      body: JSON.stringify({ operatorId: "operator-recruitment" }),
    });
    expect(hired).toMatchObject({
      status: 201,
      body: {
        recruitment: { status: "hired", hiredAt: expect.any(String) },
        worker: { id: worker.body.id, status: "ready" },
      },
    });
    expect(
      (
        await request(`/workers/${worker.body.id}/recruitment/hire`, {
          method: "POST",
          body: JSON.stringify({ operatorId: "operator-recruitment" }),
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await request(`/workers/${worker.body.id}/recruitment`, {
          method: "POST",
          body: JSON.stringify({
            jobDescription: "Restarted job",
            operatorId: "operator-recruitment",
          }),
        })
      ).status,
    ).toBe(409);
    expect(
      (
        (await dataSource?.query(
          `SELECT action, result FROM audit_logs
           WHERE worker_id = $1 AND action LIKE 'recruitment.%'
           ORDER BY created_at, id`,
          [worker.body.id],
        )) as Array<{ action: string; result: string }>
      ).map(({ action, result }) => ({ action, result })),
    ).toEqual([
      { action: "recruitment.start", result: "success" },
      { action: "recruitment.readiness", result: "failure" },
      { action: "recruitment.readiness", result: "success" },
      { action: "recruitment.hire", result: "success" },
    ]);
  });

  it("creates customizable worker templates with immutable versions and safe defaults", async () => {
    const skill = await request<LoadedSkill>("/skills/register", {
      method: "POST",
      body: JSON.stringify({ definitionPath: "research/SKILL.md" }),
    });
    const toolRows = (await dataSource?.query(
      `INSERT INTO tools
         (slug, name, description, permissions, input_schema)
       VALUES ('template-browser', 'Template Browser', 'Controlled browser',
               '["browser.navigate","browser.screenshot"]'::jsonb,
               '{}'::jsonb)
       RETURNING id`,
    )) as Array<{ id: string }>;
    const toolId = toolRows[0]?.id ?? "";
    const templateInput = {
      slug: "researcher",
      name: "Researcher",
      description: "Research worker defaults",
      role: "Research Agent",
      domainId,
      avatarId: "mounir",
      voiceId: "professional-en",
      runtimeProfileId: "codex-default",
      workstationProfileId: "linux-research",
      defaultSkillIds: [skill.body.id],
      defaultTools: [{ toolId, permissions: ["browser.navigate"] }],
    };
    const created = await request<WorkerTemplate>("/worker-templates", {
      method: "POST",
      body: JSON.stringify(templateInput),
    });
    expect(created).toMatchObject({
      status: 201,
      body: { ...templateInput, version: 1 },
    });
    expect(
      (await request<WorkerTemplate>(`/worker-templates/${created.body.id}`))
        .body,
    ).toEqual(created.body);
    expect(
      (await request<WorkerTemplate[]>("/worker-templates")).body.map(
        ({ slug }) => slug,
      ),
    ).toEqual(["digital-marketing-agent", "researcher"]);

    const updated = await request<WorkerTemplate>(
      `/worker-templates/${created.body.id}`,
      {
        method: "PATCH",
        body: JSON.stringify({ version: 1, role: "Senior Research Agent" }),
      },
    );
    expect(updated).toMatchObject({
      status: 200,
      body: { role: "Senior Research Agent", version: 2 },
    });
    const versions = await request<WorkerTemplateVersion[]>(
      `/worker-templates/${created.body.id}/versions`,
    );
    expect(
      versions.body.map(({ version, role }) => ({ version, role })),
    ).toEqual([
      { version: 1, role: "Research Agent" },
      { version: 2, role: "Senior Research Agent" },
    ]);
    expect(
      (
        await request(`/worker-templates/${created.body.id}`, {
          method: "PATCH",
          body: JSON.stringify({ version: 1, role: "Stale edit" }),
        })
      ).body,
    ).toMatchObject({ code: "WORKER_TEMPLATE_VERSION_CONFLICT" });
    expect(
      (
        await request("/worker-templates", {
          method: "POST",
          body: JSON.stringify(templateInput),
        })
      ).body,
    ).toMatchObject({ code: "WORKER_TEMPLATE_DUPLICATE" });
    expect(
      (
        await request("/worker-templates", {
          method: "POST",
          body: JSON.stringify({
            ...templateInput,
            slug: "privilege-escalation",
            defaultTools: [{ toolId, permissions: ["shell.execute"] }],
          }),
        })
      ).body,
    ).toMatchObject({ code: "WORKER_TEMPLATE_REFERENCE_INVALID" });
    expect(
      (
        await request("/worker-templates", {
          method: "POST",
          body: JSON.stringify({ name: "Incomplete" }),
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await request(`/worker-templates/${created.body.id}`, {
          method: "DELETE",
        })
      ).status,
    ).toBe(204);
    expect((await request(`/worker-templates/${created.body.id}`)).status).toBe(
      404,
    );
    expect(
      (
        await request<WorkerTemplateVersion[]>(
          `/worker-templates/${created.body.id}/versions`,
        )
      ).body,
    ).toHaveLength(2);
  });

  it("rejects invalid skill definitions and filesystem paths", async () => {
    expect(
      (
        await request("/skills/register", {
          method: "POST",
          body: JSON.stringify({ definitionPath: "../outside/SKILL.md" }),
        })
      ).status,
    ).toBe(400);
    const invalid = await request("/skills/register", {
      method: "POST",
      body: JSON.stringify({ definitionPath: "invalid/SKILL.md" }),
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toMatchObject({ code: "SKILL_DEFINITION_INVALID" });
  });
});
