import { randomUUID } from "node:crypto";
import type {
  MeetingJoinRequest,
  MeetingProvider,
  MeetingProviderOperationContext,
  MeetingScreenSource,
  ProviderMeetingConnection,
} from "@1122/meeting-protocol";
import type {
  JitsiAdapterOptions,
  JitsiMeetingMetadata,
  JitsiRuntimeConnection,
} from "./contracts.js";
import { JitsiAdapterError } from "./errors.js";

const ROOM = /^[\p{L}\p{N}][\p{L}\p{N}_.-]{0,199}$/u;

interface ActiveJitsiConnection {
  readonly meetingId: string;
  readonly workerId: string;
  readonly roomName: string;
  readonly runtime: JitsiRuntimeConnection;
}

function parseMeetingUrl(raw: string): { url: URL; roomName: string } {
  const url = new URL(raw);
  const segments = url.pathname.split("/").filter(Boolean);
  const encoded = segments.at(-1);
  let roomName = "";
  try {
    roomName = encoded === undefined ? "" : decodeURIComponent(encoded);
  } catch {
    throw new JitsiAdapterError(
      "JITSI_VALIDATION",
      "Jitsi room name is invalid",
    );
  }
  if (!ROOM.test(roomName))
    throw new JitsiAdapterError(
      "JITSI_VALIDATION",
      "Jitsi room name is invalid",
    );
  return { url, roomName };
}

function safeProviderFailure(
  code: "JITSI_JOIN_FAILED" | "JITSI_OPERATION_FAILED",
  error: unknown,
): JitsiAdapterError {
  if (error instanceof JitsiAdapterError) return error;
  return new JitsiAdapterError(
    code,
    code === "JITSI_JOIN_FAILED"
      ? "Jitsi meeting join failed"
      : "Jitsi meeting operation failed",
  );
}

export class JitsiMeetingProvider implements MeetingProvider {
  readonly descriptor = Object.freeze({
    id: "jitsi",
    name: "Jitsi Meet",
    capabilities: Object.freeze([
      "audio.receive",
      "audio.send",
      "camera.send",
      "screen.share",
      "metadata.read",
    ] as const),
  });

  private readonly allowedOrigins: ReadonlySet<string>;
  private readonly allowedScreenSources: ReadonlySet<
    MeetingScreenSource["kind"]
  >;
  private readonly connections = new Map<string, ActiveJitsiConnection>();

  constructor(private readonly options: JitsiAdapterOptions) {
    if (options.allowedOrigins.length === 0)
      throw new JitsiAdapterError(
        "JITSI_VALIDATION",
        "At least one Jitsi origin must be allowed",
      );
    this.allowedOrigins = new Set(
      options.allowedOrigins.map((origin) => new URL(origin).origin),
    );
    this.allowedScreenSources = new Set(
      options.allowedScreenSources ?? ["presentation", "browser"],
    );
  }

  async join(
    request: MeetingJoinRequest,
    signal: AbortSignal,
  ): Promise<ProviderMeetingConnection> {
    const { url, roomName } = parseMeetingUrl(request.meetingUrl);
    if (!this.allowedOrigins.has(url.origin))
      throw new JitsiAdapterError(
        "JITSI_ORIGIN_DENIED",
        "Jitsi meeting origin is not allowed",
      );
    let jwt: string | undefined;
    if (request.credentialHandle !== undefined) {
      if (!this.options.credentialResolver)
        throw new JitsiAdapterError(
          "JITSI_CREDENTIAL_UNAVAILABLE",
          "Jitsi credential resolver is unavailable",
        );
      jwt = await this.options.credentialResolver.resolve(
        request.credentialHandle,
        signal,
      );
      if (!jwt.trim())
        throw new JitsiAdapterError(
          "JITSI_CREDENTIAL_UNAVAILABLE",
          "Jitsi credential is unavailable",
        );
    }
    try {
      const runtime = await this.options.runtime.connect(
        {
          meetingId: request.meetingId,
          workerId: request.workerId,
          meetingUrl: url.toString(),
          roomName,
          displayName: request.displayName,
          ...(jwt === undefined ? {} : { jwt }),
        },
        signal,
      );
      const id = randomUUID();
      this.connections.set(id, {
        meetingId: request.meetingId,
        workerId: request.workerId,
        roomName,
        runtime,
      });
      return Object.freeze({
        id,
        externalMeetingId: roomName,
        participantId: runtime.participantId,
        joinedAt: new Date().toISOString(),
        metadata: Object.freeze({
          provider: "jitsi",
          roomName,
          origin: url.origin,
        }),
      });
    } catch (error) {
      throw safeProviderFailure("JITSI_JOIN_FAILED", error);
    }
  }

  async leave(context: MeetingProviderOperationContext): Promise<void> {
    const active = this.require(context);
    try {
      await active.runtime.leave(context.signal);
      this.connections.delete(context.connection.id);
    } catch (error) {
      throw safeProviderFailure("JITSI_OPERATION_FAILED", error);
    }
  }

  mute(context: MeetingProviderOperationContext): Promise<void> {
    return this.operate(context, (runtime) =>
      runtime.setAudioMuted(true, context.signal),
    );
  }

  unmute(context: MeetingProviderOperationContext): Promise<void> {
    return this.operate(context, (runtime) =>
      runtime.setAudioMuted(false, context.signal),
    );
  }

  startCamera(context: MeetingProviderOperationContext): Promise<void> {
    return this.operate(context, (runtime) =>
      runtime.setVideoMuted(false, context.signal),
    );
  }

  stopCamera(context: MeetingProviderOperationContext): Promise<void> {
    return this.operate(context, (runtime) =>
      runtime.setVideoMuted(true, context.signal),
    );
  }

  async shareScreen(
    context: MeetingProviderOperationContext,
    source: MeetingScreenSource,
  ): Promise<void> {
    if (!this.allowedScreenSources.has(source.kind))
      throw new JitsiAdapterError(
        "JITSI_PERMISSION_DENIED",
        "Jitsi screen source is not allowed",
      );
    await this.operate(context, (runtime) =>
      runtime.setScreenSharing(true, source, context.signal),
    );
  }

  stopScreenShare(context: MeetingProviderOperationContext): Promise<void> {
    return this.operate(context, (runtime) =>
      runtime.setScreenSharing(false, undefined, context.signal),
    );
  }

  async getMeetingMetadata(
    meetingId: string,
    workerId: string,
    signal: AbortSignal = new AbortController().signal,
  ): Promise<JitsiMeetingMetadata> {
    const active = [...this.connections.values()].find(
      (value) => value.meetingId === meetingId && value.workerId === workerId,
    );
    if (!active)
      throw new JitsiAdapterError(
        "JITSI_CONNECTION_NOT_FOUND",
        "Jitsi connection was not found",
      );
    try {
      return await active.runtime.getMetadata(signal);
    } catch (error) {
      throw safeProviderFailure("JITSI_OPERATION_FAILED", error);
    }
  }

  private require(
    context: MeetingProviderOperationContext,
  ): ActiveJitsiConnection {
    const active = this.connections.get(context.connection.id);
    if (
      !active ||
      active.meetingId !== context.meetingId ||
      active.workerId !== context.workerId
    )
      throw new JitsiAdapterError(
        "JITSI_CONNECTION_NOT_FOUND",
        "Jitsi connection was not found",
      );
    return active;
  }

  private async operate(
    context: MeetingProviderOperationContext,
    operation: (runtime: JitsiRuntimeConnection) => Promise<void>,
  ): Promise<void> {
    try {
      await operation(this.require(context).runtime);
    } catch (error) {
      throw safeProviderFailure("JITSI_OPERATION_FAILED", error);
    }
  }
}
