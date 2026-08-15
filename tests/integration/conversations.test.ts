import { ConversationReferenceError, ConversationService, PostgresConversationRepository } from "@1122/conversations";
import { initializeDatabase, migrateDatabase, seedSystemData, type DatabaseConfig } from "@1122/database";
import { InMemoryEventBus, type AnyDomainEvent } from "@1122/events";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startTestPostgres, stopTestPostgres } from "../support/postgres.js";

describe("conversation memory with PostgreSQL", () => {
  let containerName: string | undefined;
  let source: DataSource;
  let workerId: string;
  let otherId: string;
  let taskId: string;
  let otherTaskId: string;
  let runId: string;
  let fileId: string;
  let repository: PostgresConversationRepository;
  let service: ConversationService;
  let events: AnyDomainEvent[];

  beforeAll(async () => {
    const postgres = await startTestPostgres();
    containerName = postgres.containerName;
    const config: DatabaseConfig = { url: postgres.connectionString, poolSize: 6 };
    source = await initializeDatabase(config);
    await migrateDatabase(source);
    const { digitalMarketingDomainId } = await seedSystemData(source);
    const workers = (await source.query(
      `INSERT INTO workers (slug,name,role,domain_id,runtime_profile_id)
       VALUES ('conversation-owner','Conversation Owner','Agent',$1,'test'),('conversation-other','Conversation Other','Agent',$1,'test') RETURNING id,slug`, [digitalMarketingDomainId])) as Array<{id:string;slug:string}>;
    workerId = workers.find(({slug}) => slug === "conversation-owner")?.id ?? "";
    otherId = workers.find(({slug}) => slug === "conversation-other")?.id ?? "";
  }, 120_000);

  beforeEach(async () => {
    await source.query("DELETE FROM conversation_attachments");
    await source.query("DELETE FROM conversation_tool_calls");
    await source.query("DELETE FROM conversation_messages");
    await source.query("DELETE FROM conversation_participants");
    await source.query("DELETE FROM conversations");
    await source.query("DELETE FROM workspace_files");
    await source.query("DELETE FROM worker_events WHERE task_id IS NOT NULL");
    await source.query("DELETE FROM approval_requests");
    await source.query("DELETE FROM task_plan_steps");
    await source.query("DELETE FROM task_plans");
    await source.query("DELETE FROM task_runs");
    await source.query("DELETE FROM tasks");
    const tasks = (await source.query(
      `INSERT INTO tasks (worker_id,title,objective,status) VALUES ($1,'Owner task','Continue conversation','running'),($2,'Other task','Private','running') RETURNING id,worker_id`, [workerId, otherId])) as Array<{id:string;worker_id:string}>;
    taskId = tasks.find(({worker_id}) => worker_id === workerId)?.id ?? "";
    otherTaskId = tasks.find(({worker_id}) => worker_id === otherId)?.id ?? "";
    const runs = (await source.query(
      `INSERT INTO task_runs (task_id,attempt,status,runtime_provider,runtime_profile_version) VALUES ($1,1,'running','test','v1') RETURNING id`, [taskId])) as Array<{id:string}>;
    runId = runs[0]?.id ?? "";
    const files = (await source.query(
      `INSERT INTO workspace_files (worker_id,task_id,path,creator_type,creator_id,source,media_type,size_bytes,sha256) VALUES ($1,$2,'/workspace/output/brief.pdf','worker',$3,'task-output','application/pdf',12,$4) RETURNING id`, [workerId, taskId, workerId, "a".repeat(64)])) as Array<{id:string}>;
    fileId = files[0]?.id ?? "";
    events = [];
    const bus = new InMemoryEventBus();
    bus.subscribeAll((event) => { events.push(event); });
    repository = new PostgresConversationRepository(source);
    service = new ConversationService(repository, bus);
  });

  afterAll(async () => { if (source?.isInitialized) await source.destroy(); await stopTestPostgres(containerName); });

  it("restores bounded chronological context with participants, tool calls, and attachments", async () => {
    const conversation = await service.create({ workerId, workerName: "Mounir", relatedTaskId: taskId, title: "Campaign", participants: [{ type: "operator", participantId: "operator-1", displayName: "Operator" }] });
    const first = await service.addMessage(workerId, conversation.id, { authorType: "operator", authorId: "operator-1", role: "user", content: "Prepare the campaign" });
    const second = await service.addMessage(workerId, conversation.id, { authorType: "worker", authorId: workerId, role: "assistant", content: "I prepared a sourced brief." });
    await repository.recordToolCall(workerId, conversation.id, second.id, { taskId, runId, toolName: "browser.navigate", externalCallId: "call-1", status: "completed", finishedAt: new Date() });
    await repository.attach(workerId, conversation.id, second.id, fileId);
    const third = await service.addMessage(workerId, conversation.id, { authorType: "operator", authorId: "operator-1", role: "user", content: "Continue with the post" });

    const restarted = new PostgresConversationRepository(source);
    const context = await restarted.context(workerId, conversation.id, 2);
    expect(context.hasMore).toBe(true);
    expect(context.messages.map(({id}) => id)).toEqual([second.id, third.id]);
    expect(context.messages[0]).toMatchObject({ toolCalls: [expect.objectContaining({ externalCallId: "call-1" })], attachments: [expect.objectContaining({ workspaceFileId: fileId })] });
    expect(context.conversation.participants).toHaveLength(2);
    expect(events.map(({type}) => type)).toEqual(["conversation.created", "conversation.message.created", "conversation.message.created", "conversation.message.created"]);
    expect(JSON.stringify(events)).not.toContain(first.content);
  });

  it("enforces worker, task, author, message, and attachment ownership", async () => {
    await expect(service.create({ workerId, workerName: "Mounir", relatedTaskId: otherTaskId })).rejects.toBeInstanceOf(ConversationReferenceError);
    const conversation = await service.create({ workerId, workerName: "Mounir", relatedTaskId: taskId, participants: [{ type: "operator", participantId: "operator-1", displayName: "Operator" }] });
    await expect(service.addMessage(workerId, conversation.id, { authorType: "operator", authorId: "missing", role: "user", content: "Invalid author" })).rejects.toBeInstanceOf(ConversationReferenceError);
    await expect(repository.context(otherId, conversation.id)).rejects.toMatchObject({ code: "CONVERSATION_NOT_FOUND" });
    const message = await service.addMessage(workerId, conversation.id, { authorType: "operator", authorId: "operator-1", role: "user", content: "Valid" });
    await expect(repository.attach(otherId, conversation.id, message.id, fileId)).rejects.toBeInstanceOf(ConversationReferenceError);
    await expect(service.relateTask(workerId, conversation.id, message.id, otherTaskId)).rejects.toBeInstanceOf(ConversationReferenceError);
  });

  it("rejects unbounded context reads", async () => {
    const conversation = await service.create({ workerId, workerName: "Mounir" });
    await expect(repository.context(workerId, conversation.id, 101)).rejects.toMatchObject({ code: "CONVERSATION_VALIDATION" });
  });
});
