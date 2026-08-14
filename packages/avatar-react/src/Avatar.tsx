import { forwardRef } from "react";
import type { AvatarControllerApi } from "@1122/avatar-core";
import type { WorkerDefinition } from "@1122/avatar-protocol";
import { AvatarRuntime, type AvatarRuntimeProps } from "./AvatarRuntime.js";

export interface AvatarProps extends Omit<AvatarRuntimeProps, "worker"> {
  avatarId: string;
  name?: string;
  role?: string;
}

export const Avatar = forwardRef<AvatarControllerApi | null, AvatarProps>(function Avatar(
  { avatarId, name = avatarId, role = "AI Worker", ...runtimeProps },
  ref,
) {
  const worker: WorkerDefinition = { id: `${avatarId}-worker`, name, role, avatar: { id: avatarId } };
  return <AvatarRuntime ref={ref} worker={worker} {...runtimeProps} />;
});
