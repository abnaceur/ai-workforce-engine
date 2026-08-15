import { createDomainEvent, type AnyDomainEvent } from "@1122/events";
import type { JsonValue } from "@1122/task-protocol";
import type { DataSource, EntityManager } from "typeorm";
import type { KnowledgeChunk, KnowledgeResource, PreparedKnowledgeResource, RetrievedKnowledge, RetrieveKnowledgeInput } from "./contracts.js";
import { KnowledgeNotFoundError, KnowledgeReferenceError, KnowledgeVersionConflictError } from "./errors.js";
import { normalizeKnowledgeQuery, validateKnowledgeIdentity } from "./validation.js";

interface ResourceRow { id:string; worker_id:string; slug:string; title:string; version:number; source_kind:"inline"|"workspace_file"; workspace_file_id:string|null; media_type:string; content_hash:string; definition_hash:string; tags:string[]; metadata:Record<string,JsonValue>; chunk_count:number; created_at:Date; deleted_at:Date|null }
interface ChunkRow { id:string; resource_id:string; ordinal:number; content:string; content_hash:string; character_count:number; relevance?:number|string }
export interface KnowledgeMutation { readonly resource: KnowledgeResource; readonly event?: AnyDomainEvent }
export interface KnowledgeRepository {
  ingest(input: PreparedKnowledgeResource): Promise<KnowledgeMutation>;
  findById(workerId:string,id:string):Promise<KnowledgeResource|undefined>;
  listVersions(workerId:string,slug:string):Promise<readonly KnowledgeResource[]>;
  retrieve(input:RetrieveKnowledgeInput):Promise<readonly RetrievedKnowledge[]>;
  remove(workerId:string,id:string):Promise<KnowledgeMutation>;
}

const RESOURCE_COLUMNS = "id,worker_id,slug,title,version,source_kind,workspace_file_id,media_type,content_hash,definition_hash,tags,metadata,chunk_count,created_at,deleted_at";
function resource(row:ResourceRow):KnowledgeResource { return Object.freeze({ id:row.id,workerId:row.worker_id,slug:row.slug,title:row.title,version:row.version,sourceKind:row.source_kind,...(row.workspace_file_id?{workspaceFileId:row.workspace_file_id}:{}),mediaType:row.media_type,contentHash:row.content_hash,tags:Object.freeze([...row.tags]),metadata:Object.freeze({...row.metadata}),chunkCount:row.chunk_count,createdAt:row.created_at,...(row.deleted_at?{deletedAt:row.deleted_at}:{}) }); }
function chunk(row:ChunkRow):KnowledgeChunk { return Object.freeze({id:row.id,resourceId:row.resource_id,ordinal:row.ordinal,content:row.content,contentHash:row.content_hash,characterCount:row.character_count}); }
function code(error:unknown):string|undefined { if(typeof error!=="object"||error===null)return undefined; const value=error as {code?:string;driverError?:{code?:string}}; return value.driverError?.code??value.code; }
function mutationRows<T>(value:unknown):T[]{ if(!Array.isArray(value))throw new Error("Knowledge mutation returned invalid data"); return (Array.isArray(value[0])&&typeof value[1]==="number"?value[0]:value) as T[]; }

async function knowledgeEvent(manager:EntityManager,value:KnowledgeResource,type:"knowledge.ingested"|"knowledge.deleted"):Promise<AnyDomainEvent>{
  const data={knowledgeId:value.id,workerId:value.workerId,slug:value.slug,version:value.version};
  const rows=(await manager.query("INSERT INTO worker_events (worker_id,type,payload) VALUES ($1,$2,$3::jsonb) RETURNING id,sequence,occurred_at",[value.workerId,type,JSON.stringify({schemaVersion:1,...data})])) as Array<{id:string;sequence:string;occurred_at:Date}>;
  const row=rows[0]; if(!row)throw new Error("Knowledge event insert returned no data");
  return createDomainEvent({id:row.id,sequence:row.sequence,type,occurredAt:row.occurred_at,subject:{kind:"knowledge",id:value.id},correlation:{workerId:value.workerId},data});
}

export class PostgresKnowledgeRepository implements KnowledgeRepository {
  constructor(private readonly dataSource:DataSource){}
  async ingest(input:PreparedKnowledgeResource):Promise<KnowledgeMutation>{
    try{return await this.dataSource.transaction("SERIALIZABLE",async(manager)=>{
      await manager.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",[`${input.workerId}:${input.slug}`]);
      const workers=(await manager.query("SELECT id FROM workers WHERE id=$1 AND deleted_at IS NULL FOR SHARE",[input.workerId])) as Array<{id:string}>; if(!workers[0])throw new KnowledgeReferenceError();
      const existing=(await manager.query(`SELECT ${RESOURCE_COLUMNS} FROM knowledge_resources WHERE worker_id=$1 AND slug=$2 AND version=$3`,[input.workerId,input.slug,input.version])) as ResourceRow[];
      if(existing[0]){ if(existing[0].deleted_at!==null||existing[0].definition_hash!==input.definitionHash)throw new KnowledgeVersionConflictError(); return Object.freeze({resource:resource(existing[0])}); }
      const latest=(await manager.query("SELECT max(version)::integer AS version FROM knowledge_resources WHERE worker_id=$1 AND slug=$2",[input.workerId,input.slug])) as Array<{version:number|null}>;
      if(latest[0]?.version!==null&&latest[0]?.version!==undefined&&input.version<=latest[0].version)throw new KnowledgeVersionConflictError();
      const inserted=(await manager.query(`INSERT INTO knowledge_resources (worker_id,slug,title,version,source_kind,workspace_file_id,media_type,content_hash,definition_hash,tags,metadata,chunk_count) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::text[],$11::jsonb,$12) RETURNING ${RESOURCE_COLUMNS}`,[input.workerId,input.slug,input.title,input.version,input.loaded.kind,input.loaded.workspaceFileId??null,input.loaded.mediaType,input.loaded.contentHash,input.definitionHash,input.tags,JSON.stringify(input.metadata),input.chunks.length])) as ResourceRow[];
      const row=inserted[0]; if(!row)throw new Error("Knowledge insert returned no data");
      for(const [ordinal,value] of input.chunks.entries())await manager.query("INSERT INTO knowledge_chunks (resource_id,worker_id,ordinal,content,content_hash,character_count) VALUES ($1,$2,$3,$4,$5,$6)",[row.id,input.workerId,ordinal,value.content,value.contentHash,value.content.length]);
      const result=resource(row); return Object.freeze({resource:result,event:await knowledgeEvent(manager,result,"knowledge.ingested")});
    });}catch(error){if(error instanceof KnowledgeReferenceError||code(error)==="23503")throw new KnowledgeReferenceError();if(error instanceof KnowledgeVersionConflictError||code(error)==="23505")throw new KnowledgeVersionConflictError();throw error;}
  }
  async findById(workerId:string,id:string):Promise<KnowledgeResource|undefined>{validateKnowledgeIdentity(workerId,id);const rows=(await this.dataSource.query(`SELECT ${RESOURCE_COLUMNS} FROM knowledge_resources WHERE id=$1 AND worker_id=$2 AND deleted_at IS NULL`,[id,workerId])) as ResourceRow[];return rows[0]?resource(rows[0]):undefined;}
  async listVersions(workerId:string,slug:string):Promise<readonly KnowledgeResource[]>{validateKnowledgeIdentity(workerId,slug,true);const rows=(await this.dataSource.query(`SELECT ${RESOURCE_COLUMNS} FROM knowledge_resources WHERE worker_id=$1 AND slug=$2 ORDER BY version`,[workerId,slug])) as ResourceRow[];return Object.freeze(rows.map(resource));}
  async retrieve(input:RetrieveKnowledgeInput):Promise<readonly RetrievedKnowledge[]>{
    const value=normalizeKnowledgeQuery(input);
    const rows=(await this.dataSource.query(`WITH query AS (SELECT CASE WHEN $2='' THEN ''::tsquery ELSE to_tsquery('simple',array_to_string(tsvector_to_array(to_tsvector('simple',$2)),' | ')) END terms)
      SELECT kr.${RESOURCE_COLUMNS.split(",").join(",kr.")},kc.id AS chunk_id,kc.resource_id,kc.ordinal,kc.content,kc.content_hash AS chunk_content_hash,kc.character_count,
      (0.80*ts_rank_cd(to_tsvector('simple',kc.content),query.terms)+0.15*CASE WHEN kr.tags&&$3::text[] THEN 1 ELSE 0 END+0.05/(1+kc.ordinal))::double precision relevance
      FROM knowledge_resources kr JOIN knowledge_chunks kc ON kc.resource_id=kr.id CROSS JOIN query
      WHERE kr.worker_id=$1 AND kr.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM knowledge_resources newer WHERE newer.worker_id=kr.worker_id AND newer.slug=kr.slug AND newer.version>kr.version)
      AND (($2<>'' AND to_tsvector('simple',kc.content)@@query.terms) OR (cardinality($3::text[])>0 AND kr.tags&&$3::text[])) ORDER BY relevance DESC,kr.slug,kr.version DESC,kc.ordinal LIMIT $4`,[value.workerId,value.query,value.tags,value.limit])) as Array<ResourceRow&{chunk_id:string;resource_id:string;ordinal:number;content:string;chunk_content_hash:string;character_count:number;relevance:number|string}>;
    return Object.freeze(rows.map(row=>Object.freeze({resource:resource(row),chunk:chunk({id:row.chunk_id,resource_id:row.resource_id,ordinal:row.ordinal,content:row.content,content_hash:row.chunk_content_hash,character_count:row.character_count}),relevance:Number(row.relevance)})));
  }
  async remove(workerId:string,id:string):Promise<KnowledgeMutation>{validateKnowledgeIdentity(workerId,id);return this.dataSource.transaction("READ COMMITTED",async manager=>{const rows=mutationRows<ResourceRow>(await manager.query(`UPDATE knowledge_resources SET deleted_at=now() WHERE id=$1 AND worker_id=$2 AND deleted_at IS NULL RETURNING ${RESOURCE_COLUMNS}`,[id,workerId]));const row=rows[0];if(!row)throw new KnowledgeNotFoundError();const result=resource(row);return Object.freeze({resource:result,event:await knowledgeEvent(manager,result,"knowledge.deleted")});});}
}
