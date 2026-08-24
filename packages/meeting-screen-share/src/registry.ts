import type {
  MeetingScreenFrameProvider,
  MeetingScreenFrameSession,
  MeetingScreenSourceAuthorizationRequest,
  MeetingScreenSourceAuthorizer,
} from "@1122/meeting-protocol";
import type { MeetingScreenTargetBinding } from "./contracts.js";
import { MeetingScreenShareError } from "./errors.js";

const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;
const KINDS = new Set([
  "workstation",
  "browser",
  "presentation",
  "application",
]);

function key(workerId: string, sourceId: string): string {
  return `${workerId}\0${sourceId}`;
}

export class MeetingScreenTargetRegistry
  implements MeetingScreenSourceAuthorizer, MeetingScreenFrameProvider
{
  private readonly bindings = new Map<string, MeetingScreenTargetBinding>();

  constructor(bindings: readonly MeetingScreenTargetBinding[]) {
    for (const binding of bindings) {
      const { target, factory } = binding;
      if (
        !ID.test(target.workerId) ||
        !ID.test(target.source.sourceId) ||
        !KINDS.has(target.source.kind) ||
        !["shareable", "protected"].includes(target.classification) ||
        typeof target.enabled !== "boolean" ||
        !factory ||
        typeof factory.open !== "function"
      )
        throw new MeetingScreenShareError(
          "MEETING_SCREEN_CONFIG_INVALID",
          "Meeting screen target configuration is invalid",
        );
      const identity = key(target.workerId, target.source.sourceId);
      if (this.bindings.has(identity))
        throw new MeetingScreenShareError(
          "MEETING_SCREEN_CONFIG_INVALID",
          "Meeting screen target identities must be unique",
        );
      this.bindings.set(
        identity,
        Object.freeze({
          target: Object.freeze({
            ...target,
            source: Object.freeze({ ...target.source }),
          }),
          factory,
        }),
      );
    }
  }

  async authorize(
    request: MeetingScreenSourceAuthorizationRequest,
  ): Promise<boolean> {
    const binding = this.resolve(request);
    return Boolean(
      binding &&
      binding.target.enabled &&
      binding.target.classification === "shareable",
    );
  }

  async open(
    request: MeetingScreenSourceAuthorizationRequest,
    signal: AbortSignal,
  ): Promise<MeetingScreenFrameSession> {
    const binding = this.resolve(request);
    if (
      signal.aborted ||
      !binding ||
      !binding.target.enabled ||
      binding.target.classification !== "shareable"
    )
      throw new MeetingScreenShareError(
        "MEETING_SCREEN_TARGET_DENIED",
        "Meeting screen target is not approved",
      );
    try {
      const session = await binding.factory.open(request, signal);
      if (
        !session ||
        typeof session.read !== "function" ||
        typeof session.close !== "function"
      )
        throw new MeetingScreenShareError(
          "MEETING_SCREEN_SOURCE_FAILED",
          "Meeting screen source returned an invalid session",
        );
      return session;
    } catch (error) {
      if (error instanceof MeetingScreenShareError) throw error;
      throw new MeetingScreenShareError(
        "MEETING_SCREEN_SOURCE_FAILED",
        "Meeting screen source could not be opened",
        true,
      );
    }
  }

  private resolve(
    request: MeetingScreenSourceAuthorizationRequest,
  ): MeetingScreenTargetBinding | undefined {
    if (
      !ID.test(request.meetingId) ||
      !ID.test(request.workerId) ||
      !ID.test(request.source.sourceId) ||
      !KINDS.has(request.source.kind)
    )
      return undefined;
    const binding = this.bindings.get(
      key(request.workerId, request.source.sourceId),
    );
    return binding?.target.source.kind === request.source.kind
      ? binding
      : undefined;
  }
}
