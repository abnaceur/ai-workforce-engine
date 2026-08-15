import { timingSafeEqual } from "node:crypto";
import type { Server as HttpServer } from "node:http";

import type { AnyDomainEvent, EventBus, Unsubscribe } from "@1122/events";
import { Server, type Socket } from "socket.io";

export type RealtimeChannel =
  | `worker:${string}`
  | `task:${string}`
  | `meeting:${string}`;

export interface SubscribeRequest {
  readonly channel: string;
  readonly afterSequence?: string;
}

export interface SubscribeResult {
  readonly ok: boolean;
  readonly replayed: number;
  readonly error?: "invalid_channel" | "invalid_sequence";
}

export interface RealtimeGatewayOptions {
  readonly secret: string;
  readonly replayLimit?: number;
  readonly pingIntervalMs?: number;
  readonly pingTimeoutMs?: number;
}

function authenticated(token: unknown, secret: string): boolean {
  if (typeof token !== "string") return false;
  const tokenBuffer = Buffer.from(token);
  const secretBuffer = Buffer.from(secret);
  return (
    tokenBuffer.length === secretBuffer.length &&
    timingSafeEqual(tokenBuffer, secretBuffer)
  );
}

function validChannel(channel: string): channel is RealtimeChannel {
  return /^(worker|task|meeting):[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    channel,
  );
}

function eventChannels(event: AnyDomainEvent): readonly RealtimeChannel[] {
  const channels = new Set<RealtimeChannel>();
  const workerId =
    event.correlation?.workerId ??
    ("workerId" in event.data ? event.data.workerId : undefined);
  const taskId =
    event.correlation?.taskId ??
    ("taskId" in event.data ? event.data.taskId : undefined);
  const meetingId =
    event.correlation?.meetingId ??
    ("meetingId" in event.data ? event.data.meetingId : undefined);
  if (workerId) channels.add(`worker:${workerId}`);
  if (taskId) channels.add(`task:${taskId}`);
  if (meetingId) channels.add(`meeting:${meetingId}`);
  return [...channels];
}

function after(event: AnyDomainEvent, sequence: string): boolean {
  if (event.sequence === undefined) return false;
  return BigInt(event.sequence) > BigInt(sequence);
}

export class RealtimeGateway {
  private readonly server: Server;
  private readonly replay = new Map<RealtimeChannel, AnyDomainEvent[]>();
  private readonly seenIds = new Set<string>();
  private readonly seenOrder: string[] = [];
  private readonly unsubscribe: Unsubscribe;
  private readonly replayLimit: number;

  constructor(
    httpServer: HttpServer,
    eventBus: EventBus,
    options: RealtimeGatewayOptions,
  ) {
    if (options.secret.length < 32)
      throw new Error(
        "Realtime authentication secret must contain 32 characters",
      );
    this.replayLimit = options.replayLimit ?? 500;
    this.server = new Server(httpServer, {
      transports: ["websocket"],
      pingInterval: options.pingIntervalMs ?? 10_000,
      pingTimeout: options.pingTimeoutMs ?? 5_000,
      serveClient: false,
    });
    this.server.use((socket, next) => {
      if (authenticated(socket.handshake.auth.token, options.secret))
        return next();
      const error = new Error("unauthorized") as Error & {
        data: { code: string };
      };
      error.data = { code: "REALTIME_UNAUTHORIZED" };
      next(error);
    });
    this.server.on("connection", (socket) => this.registerSocket(socket));
    this.unsubscribe = eventBus.subscribeAll((event) => this.forward(event));
  }

  dispose(): void {
    this.unsubscribe();
  }

  private registerSocket(socket: Socket): void {
    socket.on(
      "subscribe",
      async (
        request: SubscribeRequest,
        acknowledge: (result: SubscribeResult) => void,
      ) => {
        if (!validChannel(request.channel)) {
          acknowledge({ ok: false, replayed: 0, error: "invalid_channel" });
          return;
        }
        if (
          request.afterSequence !== undefined &&
          !/^\d+$/.test(request.afterSequence)
        ) {
          acknowledge({ ok: false, replayed: 0, error: "invalid_sequence" });
          return;
        }
        await socket.join(request.channel);
        const events =
          request.afterSequence === undefined
            ? []
            : (this.replay.get(request.channel) ?? []).filter((event) =>
                after(event, request.afterSequence as string),
              );
        for (const event of events) socket.emit("domain-event", event);
        acknowledge({ ok: true, replayed: events.length });
      },
    );
  }

  private forward(event: AnyDomainEvent): void {
    if (this.seenIds.has(event.id)) return;
    this.seenIds.add(event.id);
    this.seenOrder.push(event.id);
    if (this.seenOrder.length > this.replayLimit * 10) {
      const expired = this.seenOrder.shift();
      if (expired) this.seenIds.delete(expired);
    }

    for (const channel of eventChannels(event)) {
      const buffered = this.replay.get(channel) ?? [];
      buffered.push(event);
      if (buffered.length > this.replayLimit) buffered.shift();
      this.replay.set(channel, buffered);
      this.server.to(channel).emit("domain-event", event);
    }
  }
}
