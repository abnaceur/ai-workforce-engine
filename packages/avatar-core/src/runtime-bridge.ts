import type {
  AvatarCommand,
  AvatarCommandPayload,
  AvatarState,
} from "@1122/avatar-protocol";
import type {
  AnyDomainEvent,
  AnyEventHandler,
  Unsubscribe,
} from "@1122/events";

export interface AvatarCommandSink {
  dispatch(command: AvatarCommand): void | Promise<void>;
}
export interface AvatarEventSource {
  subscribeAll(handler: AnyEventHandler): Unsubscribe;
}

const MAX_SEEN_EVENTS = 1_000;

function commandFor(event: AnyDomainEvent): AvatarCommandPayload | undefined {
  switch (event.type) {
    case "worker.ready":
    case "worker.idle":
      return { state: "idle", expression: "neutral" };
    case "worker.started":
    case "agent.thinking":
    case "agent.tool.started":
      return { state: "thinking", expression: "focused" };
    case "worker.waiting":
    case "worker.listening":
    case "voice.turn.listening":
      return { state: "listening", expression: "listening" };
    case "voice.turn.thinking":
      return { state: "thinking", expression: "thinking" };
    case "voice.turn.speaking":
      return { state: "speaking" };
    case "voice.turn.completed":
    case "voice.turn.interrupted":
      return { state: "idle", expression: "neutral" };
    case "voice.turn.failed":
      return { state: "idle", expression: "concerned" };
    case "worker.meeting":
    case "meeting.joined":
      return { state: "listening", expression: "listening", camera: "meeting" };
    case "meeting.left":
      return { state: "idle", expression: "neutral", camera: "full-body" };
    case "tool.presentation":
      return { state: "presenting", expression: "focused", gesture: "present" };
    case "task.completed":
      return { state: "idle", expression: "positive", gesture: "success" };
    case "task.failed":
      return { state: "idle", expression: "concerned" };
    case "task.cancelled":
    case "worker.paused":
      return { state: "idle", expression: "focused" };
    case "worker.error":
      return { state: "idle", expression: "concerned" };
    case "worker.offline":
      return { state: "exiting", expression: "neutral" };
    default:
      return undefined;
  }
}

export class AvatarRuntimeBridge {
  private readonly seen = new Set<string>();
  private latestSequence?: bigint;
  private currentState: AvatarState = "idle";
  private currentExpression: AvatarCommandPayload["expression"] = "neutral";
  private resumeAfterSpeech: AvatarCommandPayload = {
    state: "idle",
    expression: "neutral",
  };
  private speechId?: string;
  constructor(
    readonly workerId: string,
    readonly avatarId: string,
    private readonly sink: AvatarCommandSink,
  ) {
    if (!workerId || !avatarId)
      throw new Error("Avatar runtime bridge identities are required");
  }
  async handle(event: AnyDomainEvent): Promise<boolean> {
    const eventWorker = (event.data as { workerId?: unknown }).workerId;
    if (eventWorker !== this.workerId || this.seen.has(event.id)) return false;
    if (event.sequence !== undefined) {
      if (!/^\d+$/.test(event.sequence)) return false;
      const sequence = BigInt(event.sequence);
      if (this.latestSequence !== undefined && sequence <= this.latestSequence)
        return false;
      this.latestSequence = sequence;
    }
    this.remember(event.id);
    if (event.type === "speech.started") {
      if (!this.speechId)
        this.resumeAfterSpeech = {
          state: this.currentState,
          expression: this.currentExpression,
        };
      this.speechId = event.data.speechId;
      await this.send({ state: "speaking" });
      return true;
    }
    if (
      event.type === "speech.completed" ||
      event.type === "speech.cancelled" ||
      event.type === "speech.failed"
    ) {
      if (this.speechId !== event.data.speechId) return false;
      this.speechId = undefined;
      await this.send(this.resumeAfterSpeech);
      return true;
    }
    const command = commandFor(event);
    if (!command) return false;
    if (command.state && this.speechId) {
      this.resumeAfterSpeech = command;
      return true;
    }
    await this.send(command);
    return true;
  }
  private async send(payload: AvatarCommandPayload): Promise<void> {
    if (payload.state) this.currentState = payload.state;
    if (payload.expression) this.currentExpression = payload.expression;
    await this.sink.dispatch(
      Object.freeze({
        type: "avatar.command",
        avatarId: this.avatarId,
        command: Object.freeze({ ...payload }),
      }),
    );
  }
  private remember(id: string): void {
    this.seen.add(id);
    if (this.seen.size > MAX_SEEN_EVENTS) {
      const oldest = this.seen.values().next().value as string | undefined;
      if (oldest) this.seen.delete(oldest);
    }
  }
}

export function bindAvatarRuntimeBridge(
  source: AvatarEventSource,
  bridge: AvatarRuntimeBridge,
): Unsubscribe {
  return source.subscribeAll(async (event) => {
    await bridge.handle(event);
  });
}
