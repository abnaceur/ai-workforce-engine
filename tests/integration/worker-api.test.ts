import { randomUUID } from "node:crypto";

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
import type { Domain, DomainVersion, Worker } from "@1122/worker-protocol";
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
  const publishedEvents: AnyDomainEvent[] = [];
  const realtimeSecret = "realtime-integration-secret-000001";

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
      avatarId: "mounir-v0",
      runtimeProfileId: "codex-default",
      ...overrides,
    });
  }

  beforeAll(async () => {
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
    });
    await app.listen(0, "127.0.0.1");
    const address = app.getHttpServer().address() as { port: number };
    baseUrl = `http://127.0.0.1:${address.port}`;
  }, 120_000);

  beforeEach(async () => {
    await dataSource?.query("TRUNCATE TABLE workers CASCADE");
    await dataSource?.query(
      `DELETE FROM domain_versions
       WHERE domain_id IN (
         SELECT id FROM domains WHERE id <> $1
       )`,
      [domainId],
    );
    await dataSource?.query("DELETE FROM domains WHERE id <> $1", [domainId]);
    publishedEvents.length = 0;
  });

  afterAll(async () => {
    await app?.close();
    if (dataSource?.isInitialized) await dataSource.destroy();
    await stopTestPostgres(containerName);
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
      avatarId: "mounir-v0",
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
      }),
    });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({
      name: "Mounir 1122",
      description: "Reference production worker",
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
      }),
    });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({
      name: "Applied Research",
      version: 2,
      objectives: ["Produce verified findings"],
    });

    const versions = await request<DomainVersion[]>(
      `/domains/${created.body.id}/versions`,
    );
    expect(versions.status).toBe(200);
    expect(versions.body).toHaveLength(2);
    expect(
      versions.body.map(({ version, name, objectives }) => ({
        version,
        name,
        objectives,
      })),
    ).toEqual([
      {
        version: 1,
        name: "Research",
        objectives: ["Find reliable sources"],
      },
      {
        version: 2,
        name: "Applied Research",
        objectives: ["Produce verified findings"],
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
});
