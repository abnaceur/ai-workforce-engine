import type { AvatarCapabilities, AvatarManifest } from "@1122/avatar-protocol";
import type { DataSource } from "typeorm";
import type { AvatarAsset, AvatarAssetRegistry, AvatarVersion } from "./contracts.js";
import { AvatarVersionConflictError } from "./errors.js";
import { compareAvatarVersions, hashAvatarManifest, normalizeAvatarManifest, validateAvatarId, validateAvatarVersion } from "./validation.js";

interface AssetRow{id:string;name:string;current_version:string;created_at:Date;updated_at:Date;deleted_at:Date|null}
interface VersionRow{id:string;avatar_id:string;name:string;version:string;model_path:string;license:string;capabilities:AvatarCapabilities;animations:string[];face_support:boolean;viseme_support:boolean;manifest:AvatarManifest;content_hash:string;created_at:Date}
const ASSET="id,name,current_version,created_at,updated_at,deleted_at";const VERSION="id,avatar_id,name,version,model_path,license,capabilities,animations,face_support,viseme_support,manifest,content_hash,created_at";
function version(row:VersionRow):AvatarVersion{return Object.freeze({id:row.id,avatarId:row.avatar_id,name:row.name,version:row.version,model:row.model_path,license:row.license,capabilities:Object.freeze({...row.capabilities}),animations:Object.freeze([...row.animations]),faceSupport:row.face_support,visemeSupport:row.viseme_support,manifest:Object.freeze({...row.manifest}),contentHash:row.content_hash,createdAt:row.created_at});}
function asset(row:AssetRow,current:VersionRow):AvatarAsset{return Object.freeze({id:row.id,name:row.name,currentVersion:version(current),createdAt:row.created_at,updatedAt:row.updated_at});}
async function combine(source:DataSource,rows:AssetRow[]):Promise<readonly AvatarAsset[]>{if(rows.length===0)return Object.freeze([]);const versions=(await source.query(`SELECT ${VERSION} FROM avatar_versions WHERE (avatar_id,version) IN (${rows.map((_,index)=>`($${index*2+1},$${index*2+2})`).join(",")})`,rows.flatMap(row=>[row.id,row.current_version]))) as VersionRow[];return Object.freeze(rows.map(row=>{const current=versions.find(item=>item.avatar_id===row.id&&item.version===row.current_version);if(!current)throw new Error("Avatar registry current version is missing");return asset(row,current);}));}

export class PostgresAvatarAssetRegistry implements AvatarAssetRegistry {
  constructor(private readonly dataSource:DataSource){}
  async register(input:unknown):Promise<AvatarAsset>{const manifest=normalizeAvatarManifest(input),hash=hashAvatarManifest(manifest);return this.dataSource.transaction("READ COMMITTED",async manager=>{
    await manager.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",[manifest.id]);
    const existing=(await manager.query(`SELECT ${VERSION} FROM avatar_versions WHERE avatar_id=$1 AND version=$2`,[manifest.id,manifest.version])) as VersionRow[];
    if(existing[0]){if(existing[0].content_hash!==hash)throw new AvatarVersionConflictError();const rows=(await manager.query(`SELECT ${ASSET} FROM avatars WHERE id=$1 AND deleted_at IS NULL`,[manifest.id])) as AssetRow[];if(!rows[0])throw new AvatarVersionConflictError();const currentRows=(await manager.query(`SELECT ${VERSION} FROM avatar_versions WHERE avatar_id=$1 AND version=$2`,[manifest.id,rows[0].current_version])) as VersionRow[];if(!currentRows[0])throw new AvatarVersionConflictError();return asset(rows[0],currentRows[0]);}
    const current=(await manager.query(`SELECT ${ASSET} FROM avatars WHERE id=$1 FOR UPDATE`,[manifest.id])) as AssetRow[];
    if(current[0]?.deleted_at||current[0]&&compareAvatarVersions(manifest.version,current[0].current_version)<=0)throw new AvatarVersionConflictError();
    await manager.query(`INSERT INTO avatars(id,name,current_version) VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE SET name=EXCLUDED.name,current_version=EXCLUDED.current_version`,[manifest.id,manifest.name,manifest.version]);
    const animations=[...new Set(Object.values(manifest.animations.clipMap).filter((item):item is string=>typeof item==="string"))].sort();
    const rows=(await manager.query(`INSERT INTO avatar_versions(avatar_id,name,version,model_path,license,capabilities,animations,face_support,viseme_support,manifest,content_hash) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9,$10::jsonb,$11) RETURNING ${VERSION}`,[manifest.id,manifest.name,manifest.version,manifest.model.path,manifest.source.license,JSON.stringify(manifest.capabilities),JSON.stringify(animations),manifest.capabilities.facialExpressions,manifest.capabilities.visemes,JSON.stringify(manifest),hash])) as VersionRow[];
    const assets=(await manager.query(`SELECT ${ASSET} FROM avatars WHERE id=$1`,[manifest.id])) as AssetRow[];if(!rows[0]||!assets[0])throw new Error("Avatar registry insert returned no data");return asset(assets[0],rows[0]);
  });}
  async get(id:string):Promise<AvatarAsset|undefined>{validateAvatarId(id);const rows=(await this.dataSource.query(`SELECT ${ASSET} FROM avatars WHERE id=$1 AND deleted_at IS NULL`,[id])) as AssetRow[];return (await combine(this.dataSource,rows))[0];}
  async getVersion(id:string,value:string):Promise<AvatarVersion|undefined>{validateAvatarId(id);validateAvatarVersion(value);const rows=(await this.dataSource.query(`SELECT ${VERSION} FROM avatar_versions WHERE avatar_id=$1 AND version=$2`,[id,value])) as VersionRow[];return rows[0]?version(rows[0]):undefined;}
  async list():Promise<readonly AvatarAsset[]>{const rows=(await this.dataSource.query(`SELECT ${ASSET} FROM avatars WHERE deleted_at IS NULL ORDER BY id`)) as AssetRow[];return combine(this.dataSource,rows);}
  async versions(id:string):Promise<readonly AvatarVersion[]>{validateAvatarId(id);const rows=(await this.dataSource.query(`SELECT ${VERSION} FROM avatar_versions WHERE avatar_id=$1 ORDER BY string_to_array(version,'.')::int[]`,[id])) as VersionRow[];return Object.freeze(rows.map(version));}
}
