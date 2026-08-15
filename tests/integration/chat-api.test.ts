import { createApiApplication } from "../../apps/api/src/application.js";
import {
  initializeDatabase,
  migrateDatabase,
  seedSystemData,
} from "@1122/database";
import type { INestApplication } from "@nestjs/common";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startTestPostgres, stopTestPostgres } from "../support/postgres.js";

describe("worker chat API with PostgreSQL", () => {
  let app: INestApplication;
  let source: DataSource;
  let containerName: string | undefined;
  let baseUrl: string;
  let workerId: string;

  async function request<T>(
    path: string,
    init?: RequestInit,
  ): Promise<{ status: number; body: T }> {
    const response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        ...(init?.body ? { "content-type": "application/json" } : {}),
        ...init?.headers,
      },
    });
    return { status: response.status, body: (await response.json()) as T };
  }

  beforeAll(async () => {
    const postgres = await startTestPostgres();
    containerName = postgres.containerName;
    source = await initializeDatabase({
      url: postgres.connectionString,
      poolSize: 5,
    });
    await migrateDatabase(source);
    const seed = await seedSystemData(source);
    const rows = (await source.query(
      `INSERT INTO workers (slug,name,role,domain_id,runtime_profile_id,status)
       VALUES ('chat-mounir','Mounir','Digital Marketing Agent',$1,'codex-default','ready') RETURNING id`,
      [seed.digitalMarketingDomainId],
    )) as Array<{ id: string }>;
    workerId = rows[0]?.id ?? "";
    app = await createApiApplication(source, { logger: false });
    await app.listen(0, "127.0.0.1");
    const address = app.getHttpServer().address() as { port: number };
    baseUrl = `http://127.0.0.1:${address.port}`;
  }, 120_000);

  beforeEach(async () => {
    await source.query(
      "TRUNCATE TABLE conversations, tasks, worker_events CASCADE",
    );
  });

  afterAll(async () => {
    await app?.close();
    if (source?.isInitialized) await source.destroy();
    await stopTestPostgres(containerName);
  });

  it("persists a work request as a traceable queued task and restores its conversation", async () => {
    const created = await request<{
      outcome: string;
      conversation: { id: string };
      message: { id: string; content: string };
      task: {
        id: string;
        status: string;
        input: { conversationId: string; messageId: string };
      };
    }>(`/workers/${workerId}/chat`, {
      method: "POST",
      body: JSON.stringify({
        operatorId: "operator-1",
        operatorName: "Operator",
        content: "Prepare tomorrow's 1122 marketing campaign.",
      }),
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      outcome: "task",
      message: { relatedTaskId: created.body.task.id },
      task: {
        status: "queued",
        input: {
          conversationId: created.body.conversation.id,
          messageId: created.body.message.id,
        },
      },
    });

    const restored = await request<{ messages: Array<{ content: string }> }>(
      `/workers/${workerId}/conversations/${created.body.conversation.id}`,
    );
    expect(restored.status).toBe(200);
    expect(restored.body.messages).toEqual([
      expect.objectContaining({
        content: "Prepare tomorrow's 1122 marketing campaign.",
        relatedTaskId: created.body.task.id,
      }),
    ]);
    const listed = await request<Array<{ id: string; status: string }>>(
      `/workers/${workerId}/tasks`,
    );
    expect(listed).toMatchObject({
      status: 200,
      body: [{ id: created.body.task.id, status: "queued" }],
    });
    const stored = (await source.query(
      "SELECT objective, idempotency_key FROM tasks WHERE id = $1",
      [created.body.task.id],
    )) as Array<{ objective: string; idempotency_key: string }>;
    expect(stored[0]).toMatchObject({
      objective: "Prepare tomorrow's 1122 marketing campaign.",
      idempotency_key: `chat-message:${created.body.message.id}`,
    });
  });

  it("requests an asynchronous runtime response without fabricating assistant text", async () => {
    const response = await request<{
      outcome: string;
      responseStatus: string;
      conversation: { id: string };
      message: { id: string };
    }>(`/workers/${workerId}/chat`, {
      method: "POST",
      body: JSON.stringify({
        operatorId: "operator-1",
        operatorName: "Operator",
        content: "How are you today?",
      }),
    });
    expect(response).toMatchObject({
      status: 201,
      body: { outcome: "conversation_response", responseStatus: "requested" },
    });
    const events = (await source.query(
      "SELECT type, payload FROM worker_events WHERE worker_id = $1 ORDER BY sequence",
      [workerId],
    )) as Array<{ type: string; payload: { messageId?: string } }>;
    expect(events.map(({ type }) => type)).toEqual([
      "conversation.created",
      "conversation.message.created",
      "conversation.response.requested",
    ]);
    expect(events[2]?.payload.messageId).toBe(response.body.message.id);
    expect(
      await source.query("SELECT id FROM tasks WHERE worker_id = $1", [
        workerId,
      ]),
    ).toEqual([]);
    expect(
      await source.query(
        "SELECT id FROM conversation_messages WHERE role = 'assistant'",
        [],
      ),
    ).toEqual([]);
  });

  it("rejects malformed attachment and cross-worker conversation references", async () => {
    const malformed = await request<{ statusCode: number }>(
      `/workers/${workerId}/chat`,
      {
        method: "POST",
        body: JSON.stringify({
          operatorId: "operator-1",
          operatorName: "Operator",
          content: "hello",
          attachmentIds: ["../secret"],
        }),
      },
    );
    expect(malformed.status).toBe(400);

    const other = (await source.query(
      `INSERT INTO workers (slug,name,role,domain_id,runtime_profile_id)
       SELECT 'chat-other','Other','Agent',domain_id,'test' FROM workers WHERE id = $1 RETURNING id`,
      [workerId],
    )) as Array<{ id: string }>;
    const first = await request<{ conversation: { id: string } }>(
      `/workers/${workerId}/chat`,
      {
        method: "POST",
        body: JSON.stringify({
          operatorId: "operator-1",
          operatorName: "Operator",
          content: "hello",
        }),
      },
    );
    const denied = await request<{ code: string }>(
      `/workers/${other[0]?.id}/chat`,
      {
        method: "POST",
        body: JSON.stringify({
          conversationId: first.body.conversation.id,
          operatorId: "operator-1",
          operatorName: "Operator",
          content: "hello",
        }),
      },
    );
    expect(denied).toMatchObject({
      status: 404,
      body: { code: "CONVERSATION_NOT_FOUND" },
    });
  });
});
