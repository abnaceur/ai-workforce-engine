import { VISEMES, type Viseme, type VisemeCue } from "@1122/avatar-protocol";

export type LipSyncSource = "provider" | "audio" | "jaw";

export interface LipSyncInput {
  readonly visemes?: readonly VisemeCue[];
  readonly audioEnergyAvailable?: boolean;
}

export interface LipSyncTarget {
  setViseme(viseme: Viseme, weight: number): void;
}

export interface AvatarLipSyncSession {
  readonly source: LipSyncSource;
  readonly active: boolean;
  update(elapsedMs: number, audioEnergy?: number): void;
  stop(): void;
}

export function audioEnergy(samples: Uint8Array | Float32Array): number {
  if (!samples.length || samples.length > 32_768)
    throw new Error("Lip-sync audio sample window is invalid");
  let squares = 0;
  for (const sample of samples) {
    const normalized =
      samples instanceof Uint8Array ? (sample - 128) / 128 : sample;
    if (!Number.isFinite(normalized) || normalized < -1 || normalized > 1)
      throw new Error("Lip-sync audio sample is invalid");
    squares += normalized * normalized;
  }
  return Math.min(1, Math.sqrt(squares / samples.length) * 2.5);
}

function validateCues(cues: readonly VisemeCue[]): readonly VisemeCue[] {
  if (cues.length > 10_000) throw new Error("Lip-sync cue limit exceeded");
  let previousStart = -1;
  return Object.freeze(
    cues.map((cue) => {
      if (
        !VISEMES.includes(cue.viseme) ||
        !Number.isFinite(cue.startMs) ||
        !Number.isFinite(cue.endMs) ||
        cue.startMs < 0 ||
        cue.endMs <= cue.startMs ||
        cue.endMs > 3_600_000 ||
        cue.startMs < previousStart ||
        (cue.weight !== undefined &&
          (!Number.isFinite(cue.weight) || cue.weight < 0 || cue.weight > 1))
      )
        throw new Error("Lip-sync cue is invalid");
      previousStart = cue.startMs;
      return Object.freeze({ ...cue });
    }),
  );
}

export class AvatarLipSync implements AvatarLipSyncSession {
  readonly source: LipSyncSource;
  private readonly cues: readonly VisemeCue[];
  private smoothedEnergy = 0;
  private stopped = false;

  constructor(
    private readonly target: LipSyncTarget,
    input: LipSyncInput = {},
  ) {
    this.cues = validateCues(input.visemes ?? []);
    this.source = this.cues.length
      ? "provider"
      : input.audioEnergyAvailable
        ? "audio"
        : "jaw";
    this.clear();
  }

  get active(): boolean {
    return !this.stopped;
  }

  update(elapsedMs: number, audioEnergy?: number): void {
    if (this.stopped) return;
    if (!Number.isFinite(elapsedMs) || elapsedMs < 0)
      throw new Error("Lip-sync playback time is invalid");
    this.clear();
    if (this.source === "provider") {
      for (const cue of this.cues) {
        if (elapsedMs < cue.startMs) break;
        if (elapsedMs >= cue.endMs) continue;
        const duration = cue.endMs - cue.startMs;
        const edge = Math.min(60, duration / 3);
        const attack = edge ? Math.min(1, (elapsedMs - cue.startMs) / edge) : 1;
        const release = edge ? Math.min(1, (cue.endMs - elapsedMs) / edge) : 1;
        this.target.setViseme(
          cue.viseme,
          Math.max(0, Math.min(1, cue.weight ?? 1, attack, release)),
        );
      }
      return;
    }
    if (this.source === "audio") {
      if (
        audioEnergy === undefined ||
        !Number.isFinite(audioEnergy) ||
        audioEnergy < 0 ||
        audioEnergy > 1
      )
        throw new Error("Lip-sync audio energy is invalid");
      const normalized = Math.max(0, (audioEnergy - 0.025) / 0.975);
      this.smoothedEnergy += (normalized - this.smoothedEnergy) * 0.55;
      const primary: Viseme = Math.floor(elapsedMs / 140) % 2 ? "oh" : "aa";
      this.target.setViseme(primary, Math.min(1, this.smoothedEnergy * 1.4));
      return;
    }
    const syllable = (Math.sin(elapsedMs * 0.026) + 1) / 2;
    const pause = Math.floor(elapsedMs / 620) % 5 === 4 ? 0.08 : 1;
    this.target.setViseme("aa", (0.18 + syllable * 0.52) * pause);
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.clear();
  }

  private clear(): void {
    for (const viseme of VISEMES) this.target.setViseme(viseme, 0);
  }
}
