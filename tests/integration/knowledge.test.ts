import { initializeDatabase, migrateDatabase, seedSystemData, type DatabaseConfig } from "@1122/database";
import { InMemoryEventBus, type AnyDomainEvent } from "@1122/events";
import { InlineKnowledgeContentLoader, KnowledgeReferenceError, KnowledgeService, KnowledgeVersionConflictError, PostgresKnowledgeRepository, prepareKnowledge } from "@1122/knowledge";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { startTestPostgres, stopTestPostgres } from "../support/postgres.js";

describe("worker knowledge base with PostgreSQL", () => {
  let containerName:string|undefined; let source:DataSource; let ownerId:string; let otherId:string; let service:KnowledgeService; let events:AnyDomainEvent[];
  beforeAll(async()=>{const postgres=await startTestPostgres();containerName=postgres.containerName;source=await initializeDatabase({url:postgres.connectionString,poolSize:6} satisfies DatabaseConfig);await migrateDatabase(source);const {digitalMarketingDomainId}=await seedSystemData(source);const workers=(await source.query("INSERT INTO workers (slug,name,role,domain_id,runtime_profile_id) VALUES ('knowledge-owner','Knowledge Owner','Agent',$1,'test'),('knowledge-other','Knowledge Other','Agent',$1,'test') RETURNING id,slug",[digitalMarketingDomainId])) as Array<{id:string;slug:string}>;ownerId=workers.find(row=>row.slug==="knowledge-owner")?.id??"";otherId=workers.find(row=>row.slug==="knowledge-other")?.id??"";},120_000);
  beforeEach(async()=>{await source.query("DELETE FROM knowledge_chunks");await source.query("DELETE FROM knowledge_resources");await source.query("DELETE FROM workspace_files");await source.query("DELETE FROM worker_events WHERE type LIKE 'knowledge.%'");events=[];const bus=new InMemoryEventBus();bus.subscribeAll(event=>{events.push(event);});service=new KnowledgeService(new PostgresKnowledgeRepository(source),new InlineKnowledgeContentLoader(),bus);});
  afterAll(async()=>{if(source?.isInitialized)await source.destroy();await stopTestPostgres(containerName);});

  it("persists immutable versions, reloads after restart, and retrieves only the latest version",async()=>{
    const first=await service.ingest({workerId:ownerId,slug:"brand-guide",title:"1122 Brand Guide",version:1,source:{kind:"inline",mediaType:"text/markdown",content:"Legacy orange curriculum messaging."},tags:["brand"]});
    await expect(service.ingest({workerId:ownerId,slug:"brand-guide",title:"1122 Brand Guide",version:1,source:{kind:"inline",mediaType:"text/markdown",content:"Legacy orange curriculum messaging."},tags:["brand"]})).resolves.toEqual(first);
    await expect(service.ingest({workerId:ownerId,slug:"brand-guide",title:"Changed",version:1,source:{kind:"inline",mediaType:"text/plain",content:"changed"}})).rejects.toBeInstanceOf(KnowledgeVersionConflictError);
    const latest=await service.ingest({workerId:ownerId,slug:"brand-guide",title:"1122 Brand Guide",version:2,source:{kind:"inline",mediaType:"text/markdown",content:`Current professional AI education language. ${"Evidence based classroom guidance. ".repeat(100)}`},tags:["brand","education"],metadata:{approved:true}});
    const restarted=new KnowledgeService(new PostgresKnowledgeRepository(source),new InlineKnowledgeContentLoader(),new InMemoryEventBus());
    await expect(restarted.get(ownerId,latest.id)).resolves.toEqual(latest);
    await expect(restarted.versions(ownerId,"brand-guide")).resolves.toHaveLength(2);
    await expect(restarted.retrieve({workerId:ownerId,query:"legacy orange"})).resolves.toEqual([]);
    const results=await restarted.retrieve({workerId:ownerId,query:"classroom evidence",limit:3});
    expect(results.length).toBeGreaterThan(0);expect(results.every(result=>result.resource.id===latest.id)).toBe(true);expect(results.every(result=>result.chunk.characterCount===result.chunk.content.length)).toBe(true);
    expect(events).toHaveLength(2);expect(events.map(event=>event.type)).toEqual(["knowledge.ingested","knowledge.ingested"]);expect(JSON.stringify(events)).not.toContain("curriculum");
    await restarted.remove(ownerId,latest.id);
    await expect(restarted.retrieve({workerId:ownerId,tags:["brand"]})).resolves.toEqual([]);
    await expect(service.ingest({workerId:ownerId,slug:"brand-guide",title:"1122 Brand Guide",version:2,source:{kind:"inline",mediaType:"text/markdown",content:`Current professional AI education language. ${"Evidence based classroom guidance. ".repeat(100)}`},tags:["brand","education"],metadata:{approved:true}})).rejects.toBeInstanceOf(KnowledgeVersionConflictError);
  });

  it("enforces worker and workspace ownership and parameterizes hostile queries",async()=>{
    const owned=await service.ingest({workerId:ownerId,slug:"product-docs",title:"Product Docs",version:1,source:{kind:"inline",mediaType:"text/plain",content:"Private admissions workflow reference."}});
    await expect(service.get(otherId,owned.id)).rejects.toMatchObject({code:"KNOWLEDGE_NOT_FOUND"});
    await expect(service.retrieve({workerId:otherId,query:"admissions"})).resolves.toEqual([]);
    const files=(await source.query("INSERT INTO workspace_files (worker_id,path,creator_type,creator_id,source,media_type,size_bytes,sha256) VALUES ($1,'/workspace/output/private.md','worker',$2,'test','text/markdown',7,$3) RETURNING id",[otherId,otherId,"a".repeat(64)])) as Array<{id:string}>;
    const text="private";const loaded={kind:"workspace_file" as const,workspaceFileId:files[0]?.id??"",mediaType:"text/markdown",content:text,contentHash:createHash("sha256").update(text).digest("hex")};
    const prepared=prepareKnowledge({workerId:ownerId,slug:"cross-worker",title:"Cross Worker",version:1,source:{kind:"workspace_file",workstationId:ownerId,workspaceFileId:loaded.workspaceFileId}},loaded);
    await expect(new PostgresKnowledgeRepository(source).ingest(prepared)).rejects.toBeInstanceOf(KnowledgeReferenceError);
    await expect(service.retrieve({workerId:ownerId,query:"'); DROP TABLE knowledge_resources; --"})).resolves.toEqual([]);
    expect(await source.query("SELECT to_regclass('public.knowledge_resources') AS name")).toEqual([{name:"knowledge_resources"}]);
  });
});
