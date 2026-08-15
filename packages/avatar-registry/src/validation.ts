import { createHash } from "node:crypto";
import { parseAvatarManifest, type AvatarManifest } from "@1122/avatar-protocol";
import { AvatarRegistryValidationError } from "./errors.js";

const ID=/^[a-z0-9]+(?:-[a-z0-9]+)*$/; const VERSION=/^\d+\.\d+(?:\.\d+)?$/;
function canonical(value:unknown):unknown { if(Array.isArray(value))return value.map(canonical);if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value as Record<string,unknown>).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,canonical(item)]));return value; }
export function normalizeAvatarManifest(value:unknown):AvatarManifest {
  let manifest:AvatarManifest;try{manifest=parseAvatarManifest(value);}catch{throw new AvatarRegistryValidationError();}
  const source=manifest.source as unknown as Record<string,unknown>;
  const capabilities=manifest.capabilities as unknown as Record<string,unknown>;
  const capabilityKeys=["body","humanoidRig","animations","gestures","headTracking","eyeTracking","facialExpressions","visemes","speech"];
  const clips=Object.values(manifest.animations.clipMap);
  if(!ID.test(manifest.id)||manifest.id.length>100||!VERSION.test(manifest.version)||manifest.version.length>30||!manifest.name.trim()||manifest.name.length>300||!["provider","asset","license"].every(key=>typeof source[key]==="string"&&Boolean((source[key] as string).trim()))||String(source.license).length>100||!capabilityKeys.every(key=>typeof capabilities[key]==="boolean")||clips.length===0||clips.some(clip=>typeof clip!=="string"||!clip.trim()||clip.length>300)||!/^\/avatars\/[a-z0-9][a-z0-9/_-]*\.glb$/.test(manifest.model.path)||manifest.model.path.includes(".."))throw new AvatarRegistryValidationError();
  return manifest;
}
export function hashAvatarManifest(manifest:AvatarManifest):string{return createHash("sha256").update(JSON.stringify(canonical(manifest))).digest("hex");}
export function compareAvatarVersions(left:string,right:string):number { if(!VERSION.test(left)||!VERSION.test(right))throw new AvatarRegistryValidationError();const a=left.split(".").map(Number),b=right.split(".").map(Number);for(let index=0;index<3;index++){const difference=(a[index]??0)-(b[index]??0);if(difference!==0)return Math.sign(difference);}return 0; }
export function validateAvatarId(id:string):void {if(!ID.test(id)||id.length>100)throw new AvatarRegistryValidationError();}
export function validateAvatarVersion(version:string):void {if(!VERSION.test(version)||version.length>30)throw new AvatarRegistryValidationError();}
