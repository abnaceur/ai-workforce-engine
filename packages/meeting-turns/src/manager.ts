import { randomUUID } from "node:crypto";
import { createDomainEvent, type EventBus } from "@1122/events";
import type {
  MeetingRemoteActivity,
  MeetingTurnArbiter,
  MeetingTurnPermit,
  MeetingTurnResponse,
} from "@1122/meeting-audio";
import { MeetingTurnError } from "./errors.js";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;

export type MeetingTurnState =
  | "listening"
  | "thinking"
  | "requesting-turn"
  | "speaking";

export interface MeetingTurnManagerOptions {
  readonly meetingId: string;
  readonly workerId: string;
  readonly silenceThresholdMs?: number;
  readonly interruptionSpeechMs?: number;
  readonly maxQueuedResponses?: number;
  readonly clock?: () => number;
}

interface PendingRequest {
  readonly response: MeetingTurnResponse;
  readonly permit: MeetingTurnPermit;
  readonly signal: AbortSignal;
  readonly resolve: (permit: MeetingTurnPermit) => void;
  readonly reject: (error: MeetingTurnError) => void;
  readonly abort: () => void;
}

function validateResponse(response: MeetingTurnResponse): void {
  if (!UUID.test(response.responseId) || !ID.test(response.participantId))
    throw new MeetingTurnError(
      "MEETING_TURN_VALIDATION",
      "Meeting turn response is invalid",
    );
}

export class MeetingTurnManager implements MeetingTurnArbiter {
  private readonly silenceThresholdMs: number;
  private readonly interruptionSpeechMs: number;
  private readonly maxQueuedResponses: number;
  private readonly clock: () => number;
  private readonly queue: PendingRequest[] = [];
  private currentPermit?: MeetingTurnPermit;
  private lastRemoteSpeechAt = Number.NEGATIVE_INFINITY;
  private interruptingParticipant?: string;
  private interruptingSpeechMs = 0;
  private interruptionRequested = false;
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private _state: MeetingTurnState = "listening";

  constructor(
    private readonly events: EventBus,
    private readonly options: MeetingTurnManagerOptions,
  ) {
    this.silenceThresholdMs = options.silenceThresholdMs ?? 700;
    this.interruptionSpeechMs = options.interruptionSpeechMs ?? 400;
    this.maxQueuedResponses = options.maxQueuedResponses ?? 8;
    this.clock = options.clock ?? (() => performance.now());
    if (
      !UUID.test(options.meetingId) ||
      !UUID.test(options.workerId) ||
      !Number.isFinite(this.silenceThresholdMs) ||
      this.silenceThresholdMs < 0 ||
      this.silenceThresholdMs > 30_000 ||
      !Number.isFinite(this.interruptionSpeechMs) ||
      this.interruptionSpeechMs < 20 ||
      this.interruptionSpeechMs > 30_000 ||
      !Number.isInteger(this.maxQueuedResponses) ||
      this.maxQueuedResponses < 1 ||
      this.maxQueuedResponses > 1_000
    )
      throw new MeetingTurnError(
        "MEETING_TURN_VALIDATION",
        "Meeting turn manager options are invalid",
      );
  }

  get state(): MeetingTurnState {
    return this._state;
  }

  observeRemoteActivity(activity: MeetingRemoteActivity): {
    interrupt: boolean;
  } {
    if (
      !ID.test(activity.participantId) ||
      !Number.isFinite(activity.durationMs) ||
      activity.durationMs <= 0 ||
      activity.durationMs > 10_000
    )
      throw new MeetingTurnError(
        "MEETING_TURN_VALIDATION",
        "Meeting remote activity is invalid",
      );
    if (!activity.speech) {
      this.interruptingParticipant = undefined;
      this.interruptingSpeechMs = 0;
      this.pump();
      return { interrupt: false };
    }
    this.lastRemoteSpeechAt = this.clock();
    if (this._state !== "speaking" || this.interruptionRequested) {
      this.pump();
      return { interrupt: false };
    }
    if (this.interruptingParticipant !== activity.participantId) {
      this.interruptingParticipant = activity.participantId;
      this.interruptingSpeechMs = 0;
    }
    this.interruptingSpeechMs += activity.durationMs;
    if (this.interruptingSpeechMs < this.interruptionSpeechMs)
      return { interrupt: false };
    this.interruptionRequested = true;
    void this.events.publish(
      createDomainEvent({
        type: "meeting.turn.interruption.requested",
        subject: { kind: "meeting", id: this.options.meetingId },
        correlation: {
          meetingId: this.options.meetingId,
          workerId: this.options.workerId,
        },
        data: {
          meetingId: this.options.meetingId,
          workerId: this.options.workerId,
          participantId: activity.participantId,
          responseId: this.currentPermit?.responseId ?? "unknown",
        },
      }),
    );
    return { interrupt: true };
  }

  async beginThinking(response: MeetingTurnResponse): Promise<void> {
    this.assertRunning();
    validateResponse(response);
    if (this._state !== "listening")
      throw new MeetingTurnError(
        "MEETING_TURN_STATE_INVALID",
        "Meeting cannot begin thinking in its current turn state",
      );
    await this.transition("thinking", response);
  }

  requestTurn(
    response: MeetingTurnResponse,
    signal: AbortSignal,
  ): Promise<MeetingTurnPermit> {
    this.assertRunning();
    validateResponse(response);
    if (this._state !== "thinking" && this._state !== "requesting-turn")
      throw new MeetingTurnError(
        "MEETING_TURN_STATE_INVALID",
        "Meeting response cannot request a turn in its current state",
      );
    if (this.queue.length >= this.maxQueuedResponses)
      throw new MeetingTurnError(
        "MEETING_TURN_QUEUE_FULL",
        "Meeting response queue is full",
        true,
      );
    if (signal.aborted)
      return Promise.reject(
        new MeetingTurnError(
          "MEETING_TURN_CANCELLED",
          "Meeting turn request was cancelled",
        ),
      );
    const permit: MeetingTurnPermit = Object.freeze({
      ...response,
      permitId: randomUUID(),
    });
    let resolve!: (value: MeetingTurnPermit) => void;
    let reject!: (error: MeetingTurnError) => void;
    const promise = new Promise<MeetingTurnPermit>((accept, decline) => {
      resolve = accept;
      reject = decline;
    });
    const abort = () => {
      const index = this.queue.findIndex(
        ({ permit: value }) => value.permitId === permit.permitId,
      );
      if (index >= 0) this.queue.splice(index, 1);
      reject(
        new MeetingTurnError(
          "MEETING_TURN_CANCELLED",
          "Meeting turn request was cancelled",
        ),
      );
      this.pump();
    };
    signal.addEventListener("abort", abort, { once: true });
    this.queue.push({ response, permit, signal, resolve, reject, abort });
    if (this._state !== "requesting-turn")
      void this.transition("requesting-turn", response);
    void this.events.publish(
      createDomainEvent({
        type: "meeting.turn.queued",
        subject: { kind: "meeting", id: this.options.meetingId },
        correlation: {
          meetingId: this.options.meetingId,
          workerId: this.options.workerId,
        },
        data: {
          meetingId: this.options.meetingId,
          workerId: this.options.workerId,
          responseId: response.responseId,
          participantId: response.participantId,
          position: this.queue.length,
        },
      }),
    );
    this.pump();
    return promise;
  }

  async beginSpeaking(permit: MeetingTurnPermit): Promise<void> {
    this.assertRunning();
    if (
      this._state !== "requesting-turn" ||
      this.currentPermit?.permitId !== permit.permitId
    )
      throw new MeetingTurnError(
        "MEETING_TURN_PERMIT_INVALID",
        "Meeting turn permit is invalid",
      );
    this.interruptionRequested = false;
    this.interruptingParticipant = undefined;
    this.interruptingSpeechMs = 0;
    await this.transition("speaking", permit);
  }

  async finishSpeaking(
    permit: MeetingTurnPermit,
    _outcome: "completed" | "interrupted" | "failed",
  ): Promise<void> {
    if (
      this._state !== "speaking" ||
      this.currentPermit?.permitId !== permit.permitId
    )
      throw new MeetingTurnError(
        "MEETING_TURN_PERMIT_INVALID",
        "Meeting turn permit is invalid",
      );
    this.currentPermit = undefined;
    this.interruptionRequested = false;
    this.interruptingParticipant = undefined;
    this.interruptingSpeechMs = 0;
    const next = this.queue[0]?.response;
    await this.transition(next ? "requesting-turn" : "listening", next);
    this.pump();
  }

  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    for (const request of this.queue) {
      request.signal.removeEventListener("abort", request.abort);
      request.reject(
        new MeetingTurnError(
          "MEETING_TURN_CANCELLED",
          "Meeting turn manager stopped",
        ),
      );
    }
    this.queue.length = 0;
    this.currentPermit = undefined;
    if (this._state !== "listening") await this.transition("listening");
  }

  private pump(): void {
    if (
      this.stopped ||
      this.currentPermit ||
      this.queue.length === 0 ||
      this._state !== "requesting-turn"
    )
      return;
    if (this.timer) clearTimeout(this.timer);
    const remaining = Math.max(
      0,
      this.silenceThresholdMs - (this.clock() - this.lastRemoteSpeechAt),
    );
    if (remaining > 0) {
      this.timer = setTimeout(() => {
        this.timer = undefined;
        this.pump();
      }, remaining);
      return;
    }
    const request = this.queue.shift();
    if (!request) return;
    request.signal.removeEventListener("abort", request.abort);
    this.currentPermit = request.permit;
    request.resolve(request.permit);
  }

  private assertRunning(): void {
    if (this.stopped)
      throw new MeetingTurnError(
        "MEETING_TURN_STATE_INVALID",
        "Meeting turn manager is stopped",
      );
  }

  private async transition(
    to: MeetingTurnState,
    response?: MeetingTurnResponse,
  ): Promise<void> {
    const from = this._state;
    if (from === to) return;
    this._state = to;
    await this.events.publish(
      createDomainEvent({
        type: "meeting.turn.state",
        subject: { kind: "meeting", id: this.options.meetingId },
        correlation: {
          meetingId: this.options.meetingId,
          workerId: this.options.workerId,
        },
        data: {
          meetingId: this.options.meetingId,
          workerId: this.options.workerId,
          from,
          to,
          ...(response
            ? {
                responseId: response.responseId,
                participantId: response.participantId,
              }
            : {}),
        },
      }),
    );
  }
}
