import { createDomainEvent, type EventBus } from "@1122/events";
import type {
  MeetingAction,
  MeetingAuthorizer,
  MeetingConnection,
  MeetingJoinRequest,
  MeetingProvider,
  MeetingProviderCapability,
  MeetingProviderOperationContext,
  MeetingScreenSource,
  MeetingScreenSourceAuthorizer,
  ProviderMeetingConnection,
} from "./contracts.js";
import { MEETING_PROVIDER_CAPABILITIES } from "./contracts.js";
import { MeetingProtocolError } from "./errors.js";

const ID = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,199}$/;
const PROVIDER_ID = /^[a-z][a-z0-9]*(?:[-_.][a-z0-9]+)*$/;

interface ActiveMeeting {
  readonly meetingId: string;
  readonly workerId: string;
  readonly provider: MeetingProvider;
  readonly connection: ProviderMeetingConnection;
  status: "active" | "leaving" | "left" | "failed";
  muted: boolean;
  cameraActive: boolean;
  screenSource?: MeetingScreenSource;
  leftAt?: string;
}

export interface MeetingCoordinatorOptions {
  readonly providers: readonly MeetingProvider[];
  readonly authorizer: MeetingAuthorizer;
  readonly events: EventBus;
  readonly screenSourceAuthorizer?: MeetingScreenSourceAuthorizer;
  readonly joinTimeoutMs?: number;
  readonly operationTimeoutMs?: number;
}

function meetingUrl(raw: string): string {
  let value: URL;
  try {
    value = new URL(raw);
  } catch {
    throw new MeetingProtocolError(
      "MEETING_VALIDATION",
      "Meeting URL is invalid",
    );
  }
  const local =
    value.hostname === "localhost" || value.hostname === "127.0.0.1";
  if (value.protocol !== "https:" && !(value.protocol === "http:" && local))
    throw new MeetingProtocolError(
      "MEETING_VALIDATION",
      "Meeting URL must use HTTPS or loopback HTTP",
    );
  if (value.username || value.password || value.hash)
    throw new MeetingProtocolError(
      "MEETING_VALIDATION",
      "Meeting URL must not contain credentials or a fragment",
    );
  return value.toString();
}

function normalizedRequest(input: MeetingJoinRequest): MeetingJoinRequest {
  if (
    !ID.test(input.meetingId) ||
    !ID.test(input.workerId) ||
    !input.displayName.trim() ||
    input.displayName.length > 200 ||
    (input.credentialHandle !== undefined && !ID.test(input.credentialHandle))
  )
    throw new MeetingProtocolError(
      "MEETING_VALIDATION",
      "Meeting join request is invalid",
    );
  const metadata = input.metadata ?? {};
  const entries = Object.entries(metadata);
  if (
    entries.length > 50 ||
    entries.some(
      ([key, value]) =>
        !ID.test(key) ||
        typeof value !== "string" ||
        value.length > 1_000 ||
        /[\r\n\0]/.test(value),
    )
  )
    throw new MeetingProtocolError(
      "MEETING_VALIDATION",
      "Meeting metadata is invalid",
    );
  return Object.freeze({
    meetingId: input.meetingId,
    workerId: input.workerId,
    meetingUrl: meetingUrl(input.meetingUrl),
    displayName: input.displayName.trim(),
    ...(input.credentialHandle === undefined
      ? {}
      : { credentialHandle: input.credentialHandle }),
    metadata: Object.freeze({ ...metadata }),
  });
}

function validateProvider(provider: MeetingProvider): void {
  const descriptor = provider.descriptor;
  if (
    !PROVIDER_ID.test(descriptor.id) ||
    !descriptor.name.trim() ||
    descriptor.name.length > 200 ||
    descriptor.capabilities.length === 0 ||
    new Set(descriptor.capabilities).size !== descriptor.capabilities.length ||
    descriptor.capabilities.some(
      (capability) => !MEETING_PROVIDER_CAPABILITIES.includes(capability),
    )
  )
    throw new MeetingProtocolError(
      "MEETING_PROVIDER_INVALID",
      "Meeting provider descriptor is invalid",
    );
}

function validateConnection(value: ProviderMeetingConnection): void {
  if (
    !value ||
    !ID.test(value.id) ||
    !ID.test(value.externalMeetingId) ||
    !ID.test(value.participantId) ||
    !Number.isFinite(Date.parse(value.joinedAt)) ||
    typeof value.metadata !== "object" ||
    value.metadata === null
  )
    throw new MeetingProtocolError(
      "MEETING_PROVIDER_RESPONSE",
      "Meeting provider returned an invalid connection",
    );
}

export class MeetingCoordinator {
  private readonly providers = new Map<string, MeetingProvider>();
  private readonly meetings = new Map<string, ActiveMeeting>();
  private readonly joiningMeetingIds = new Set<string>();
  private readonly joinTimeoutMs: number;
  private readonly operationTimeoutMs: number;

  constructor(private readonly options: MeetingCoordinatorOptions) {
    for (const provider of options.providers) {
      validateProvider(provider);
      if (this.providers.has(provider.descriptor.id))
        throw new MeetingProtocolError(
          "MEETING_PROVIDER_DUPLICATE",
          "Meeting provider ids must be unique",
        );
      this.providers.set(provider.descriptor.id, provider);
    }
    this.joinTimeoutMs = options.joinTimeoutMs ?? 30_000;
    this.operationTimeoutMs = options.operationTimeoutMs ?? 15_000;
    if (
      !Number.isSafeInteger(this.joinTimeoutMs) ||
      this.joinTimeoutMs < 100 ||
      this.joinTimeoutMs > 300_000 ||
      !Number.isSafeInteger(this.operationTimeoutMs) ||
      this.operationTimeoutMs < 100 ||
      this.operationTimeoutMs > 300_000
    )
      throw new MeetingProtocolError(
        "MEETING_VALIDATION",
        "Meeting operation timeouts are invalid",
      );
  }

  async join(
    providerId: string,
    input: MeetingJoinRequest,
  ): Promise<MeetingConnection> {
    const request = normalizedRequest(input);
    const provider = this.providers.get(providerId);
    if (!provider)
      throw new MeetingProtocolError(
        "MEETING_PROVIDER_NOT_FOUND",
        "Meeting provider is not registered",
      );
    if (
      this.meetings.has(request.meetingId) ||
      this.joiningMeetingIds.has(request.meetingId)
    )
      throw new MeetingProtocolError(
        "MEETING_ALREADY_CONNECTED",
        "Meeting already has a connection",
      );
    this.joiningMeetingIds.add(request.meetingId);
    let connection: ProviderMeetingConnection;
    try {
      await this.authorize(request.workerId, request.meetingId, "meeting.join");
      connection = await this.timed(
        (signal) => provider.join(request, signal),
        this.joinTimeoutMs,
        "MEETING_JOIN_TIMEOUT",
      );
    } finally {
      this.joiningMeetingIds.delete(request.meetingId);
    }
    validateConnection(connection);
    const active: ActiveMeeting = {
      meetingId: request.meetingId,
      workerId: request.workerId,
      provider,
      connection,
      status: "active",
      muted: false,
      cameraActive: false,
    };
    this.meetings.set(request.meetingId, active);
    await this.options.events.publish(
      createDomainEvent({
        type: "meeting.joined",
        subject: { kind: "meeting", id: request.meetingId },
        correlation: {
          workerId: request.workerId,
          meetingId: request.meetingId,
        },
        data: {
          workerId: request.workerId,
          meetingId: request.meetingId,
          providerId,
        },
      }),
    );
    return this.view(active);
  }

  get(meetingId: string, workerId: string): MeetingConnection {
    return this.view(this.requireOwned(meetingId, workerId));
  }

  async leave(meetingId: string, workerId: string): Promise<MeetingConnection> {
    const meeting = this.requireOwned(meetingId, workerId);
    if (meeting.status === "left") return this.view(meeting);
    await this.authorize(workerId, meetingId, "meeting.leave");
    meeting.status = "leaving";
    try {
      await this.operation(meeting, (context) =>
        meeting.provider.leave(context),
      );
      meeting.status = "left";
      meeting.leftAt = new Date().toISOString();
      meeting.cameraActive = false;
      meeting.screenSource = undefined;
      await this.options.events.publish(
        createDomainEvent({
          type: "meeting.left",
          subject: { kind: "meeting", id: meetingId },
          correlation: { workerId, meetingId },
          data: {
            workerId,
            meetingId,
            providerId: meeting.provider.descriptor.id,
          },
        }),
      );
    } catch (error) {
      meeting.status = "failed";
      throw error;
    }
    return this.view(meeting);
  }

  mute(meetingId: string, workerId: string): Promise<MeetingConnection> {
    return this.toggle(
      meetingId,
      workerId,
      "meeting.mute",
      "audio.send",
      "muted",
      true,
      (p, c) => p.mute(c),
    );
  }

  unmute(meetingId: string, workerId: string): Promise<MeetingConnection> {
    return this.toggle(
      meetingId,
      workerId,
      "meeting.unmute",
      "audio.send",
      "muted",
      false,
      (p, c) => p.unmute(c),
    );
  }

  startCamera(meetingId: string, workerId: string): Promise<MeetingConnection> {
    return this.toggle(
      meetingId,
      workerId,
      "meeting.camera.start",
      "camera.send",
      "cameraActive",
      true,
      (p, c) => p.startCamera(c),
    );
  }

  stopCamera(meetingId: string, workerId: string): Promise<MeetingConnection> {
    return this.toggle(
      meetingId,
      workerId,
      "meeting.camera.stop",
      "camera.send",
      "cameraActive",
      false,
      (p, c) => p.stopCamera(c),
    );
  }

  async shareScreen(
    meetingId: string,
    workerId: string,
    source: MeetingScreenSource,
  ): Promise<MeetingConnection> {
    if (
      !source ||
      !["workstation", "browser", "presentation", "application"].includes(
        source.kind,
      ) ||
      !ID.test(source.sourceId)
    )
      throw new MeetingProtocolError(
        "MEETING_VALIDATION",
        "Meeting screen source is invalid",
      );
    const meeting = this.requireActive(meetingId, workerId);
    this.requireCapability(meeting, "screen.share");
    if (meeting.screenSource)
      throw new MeetingProtocolError(
        "MEETING_SCREEN_ALREADY_ACTIVE",
        "A meeting screen source is already active",
      );
    await this.authorize(workerId, meetingId, "meeting.screen.share");
    const approvedSource = Object.freeze({ ...source });
    let approved = false;
    try {
      approved = await (
        this.options.screenSourceAuthorizer ?? {
          authorize: async () => false,
        }
      ).authorize({ meetingId, workerId, source: approvedSource });
    } catch {
      approved = false;
    }
    if (!approved)
      throw new MeetingProtocolError(
        "MEETING_SCREEN_SOURCE_DENIED",
        "Meeting screen source is not approved",
      );
    await this.operation(meeting, (context) =>
      meeting.provider.shareScreen(context, approvedSource),
    );
    meeting.screenSource = approvedSource;
    await this.publishScreenEvent(
      "meeting.screen.shared",
      meeting,
      approvedSource,
    );
    return this.view(meeting);
  }

  async stopScreenShare(
    meetingId: string,
    workerId: string,
  ): Promise<MeetingConnection> {
    const meeting = this.requireActive(meetingId, workerId);
    this.requireCapability(meeting, "screen.share");
    await this.authorize(workerId, meetingId, "meeting.screen.stop");
    await this.operation(meeting, (context) =>
      meeting.provider.stopScreenShare(context),
    );
    const source = meeting.screenSource;
    meeting.screenSource = undefined;
    if (source)
      await this.publishScreenEvent("meeting.screen.stopped", meeting, source);
    return this.view(meeting);
  }

  private publishScreenEvent(
    type: "meeting.screen.shared" | "meeting.screen.stopped",
    meeting: ActiveMeeting,
    source: MeetingScreenSource,
  ): Promise<void> {
    return this.options.events.publish(
      createDomainEvent({
        type,
        subject: { kind: "meeting", id: meeting.meetingId },
        correlation: {
          meetingId: meeting.meetingId,
          workerId: meeting.workerId,
        },
        data: {
          meetingId: meeting.meetingId,
          workerId: meeting.workerId,
          providerId: meeting.provider.descriptor.id,
          sourceKind: source.kind,
          sourceId: source.sourceId,
        },
      }),
    );
  }

  private async toggle(
    meetingId: string,
    workerId: string,
    action: MeetingAction,
    capability: MeetingProviderCapability,
    property: "muted" | "cameraActive",
    value: boolean,
    invoke: (
      provider: MeetingProvider,
      context: MeetingProviderOperationContext,
    ) => Promise<void>,
  ): Promise<MeetingConnection> {
    const meeting = this.requireActive(meetingId, workerId);
    this.requireCapability(meeting, capability);
    await this.authorize(workerId, meetingId, action);
    await this.operation(meeting, (context) =>
      invoke(meeting.provider, context),
    );
    meeting[property] = value;
    return this.view(meeting);
  }

  private async operation(
    meeting: ActiveMeeting,
    invoke: (context: MeetingProviderOperationContext) => Promise<void>,
  ): Promise<void> {
    await this.timed(
      (signal) =>
        invoke({
          meetingId: meeting.meetingId,
          workerId: meeting.workerId,
          connection: meeting.connection,
          signal,
        }),
      this.operationTimeoutMs,
      "MEETING_OPERATION_TIMEOUT",
    );
  }

  private requireCapability(
    meeting: ActiveMeeting,
    capability: MeetingProviderCapability,
  ): void {
    if (!meeting.provider.descriptor.capabilities.includes(capability))
      throw new MeetingProtocolError(
        "MEETING_CAPABILITY_UNSUPPORTED",
        "Meeting provider does not support this action",
      );
  }

  private async timed<Result>(
    invoke: (signal: AbortSignal) => Promise<Result>,
    timeoutMs: number,
    code: string,
  ): Promise<Result> {
    const controller = new AbortController();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<never>((_, reject) => {
      timeout = setTimeout(() => {
        controller.abort();
        reject(
          new MeetingProtocolError(code, "Meeting operation timed out", true),
        );
      }, timeoutMs);
    });
    try {
      return await Promise.race([invoke(controller.signal), expired]);
    } catch (error) {
      if (error instanceof MeetingProtocolError) throw error;
      const name = error instanceof Error ? error.name : "UnknownError";
      throw new MeetingProtocolError(
        "MEETING_PROVIDER_ERROR",
        `Meeting provider operation failed (${name})`,
        true,
      );
    } finally {
      if (timeout !== undefined) clearTimeout(timeout);
    }
  }

  private async authorize(
    workerId: string,
    meetingId: string,
    action: MeetingAction,
  ): Promise<void> {
    if (
      !(await this.options.authorizer.authorize({
        workerId,
        meetingId,
        action,
      }))
    )
      throw new MeetingProtocolError(
        "MEETING_PERMISSION_DENIED",
        "Meeting action is not permitted",
      );
  }

  private requireOwned(meetingId: string, workerId: string): ActiveMeeting {
    const meeting = this.meetings.get(meetingId);
    if (!meeting || meeting.workerId !== workerId)
      throw new MeetingProtocolError(
        "MEETING_NOT_FOUND",
        "Meeting connection does not exist",
      );
    return meeting;
  }

  private requireActive(meetingId: string, workerId: string): ActiveMeeting {
    const meeting = this.requireOwned(meetingId, workerId);
    if (meeting.status !== "active")
      throw new MeetingProtocolError(
        "MEETING_NOT_ACTIVE",
        "Meeting connection is not active",
      );
    return meeting;
  }

  private view(meeting: ActiveMeeting): MeetingConnection {
    return Object.freeze({
      meetingId: meeting.meetingId,
      workerId: meeting.workerId,
      providerId: meeting.provider.descriptor.id,
      status: meeting.status,
      muted: meeting.muted,
      cameraActive: meeting.cameraActive,
      ...(meeting.screenSource === undefined
        ? {}
        : { screenSource: Object.freeze({ ...meeting.screenSource }) }),
      externalMeetingId: meeting.connection.externalMeetingId,
      participantId: meeting.connection.participantId,
      joinedAt: meeting.connection.joinedAt,
      ...(meeting.leftAt === undefined ? {} : { leftAt: meeting.leftAt }),
    });
  }
}
