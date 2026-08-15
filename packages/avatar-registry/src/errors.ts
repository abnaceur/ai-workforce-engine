export class AvatarRegistryError extends Error {
  constructor(readonly code:string,message:string){super(message);this.name="AvatarRegistryError";}
}
export class AvatarRegistryValidationError extends AvatarRegistryError { constructor(){super("AVATAR_REGISTRY_VALIDATION","Avatar registry input is invalid");} }
export class AvatarVersionConflictError extends AvatarRegistryError { constructor(){super("AVATAR_VERSION_CONFLICT","Avatar version conflicts with immutable registry history");} }
