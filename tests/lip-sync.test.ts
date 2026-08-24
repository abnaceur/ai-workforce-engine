import {
  AvatarLipSync,
  audioEnergy,
  type LipSyncTarget,
} from "@1122/avatar-core";
import type { Viseme } from "@1122/avatar-protocol";
import { describe, expect, it } from "vitest";

class RecordingFace implements LipSyncTarget {
  readonly weights = new Map<Viseme, number>();
  readonly writes: Array<{ viseme: Viseme; weight: number }> = [];
  setViseme(viseme: Viseme, weight: number): void {
    this.weights.set(viseme, weight);
    this.writes.push({ viseme, weight });
  }
}

describe("avatar lip sync", () => {
  it("prioritizes provider timestamps and crossfades validated visemes", () => {
    const face = new RecordingFace();
    const session = new AvatarLipSync(face, {
      audioEnergyAvailable: true,
      visemes: [
        { viseme: "PP", startMs: 0, endMs: 120, weight: 0.9 },
        { viseme: "aa", startMs: 120, endMs: 320 },
      ],
    });
    expect(session.source).toBe("provider");
    session.update(60, 1);
    expect(face.weights.get("PP")).toBeCloseTo(0.9);
    session.update(200, 1);
    expect(face.weights.get("PP")).toBe(0);
    expect(face.weights.get("aa")).toBeGreaterThan(0);
  });

  it("preserves A E I O U and M/B/P visemes and returns to rest", () => {
    const face = new RecordingFace();
    const visemes = ["aa", "E", "ih", "oh", "ou", "PP"] as const;
    const session = new AvatarLipSync(face, {
      visemes: visemes.map((viseme, index) => ({
        viseme,
        startMs: index * 120,
        endMs: index * 120 + 120,
      })),
    });
    visemes.forEach((viseme, index) => {
      session.update(index * 120 + 60);
      expect(face.weights.get(viseme), `${viseme} did not activate`).toBe(1);
    });
    session.stop();
    expect(face.weights.get("sil")).toBe(0);
    expect([...face.weights.values()].every((weight) => weight === 0)).toBe(
      true,
    );
  });

  it("derives mouth movement from normalized audio energy", () => {
    const face = new RecordingFace();
    const session = new AvatarLipSync(face, { audioEnergyAvailable: true });
    expect(session.source).toBe("audio");
    session.update(70, 0.75);
    expect(face.weights.get("aa")).toBeGreaterThan(0.4);
    session.update(210, 0.6);
    expect(face.weights.get("aa")).toBe(0);
    expect(face.weights.get("oh")).toBeGreaterThan(0.4);
    expect(audioEnergy(Uint8Array.from([128, 160, 96, 128]))).toBeGreaterThan(
      0,
    );
    expect(audioEnergy(Float32Array.from([0, 0, 0]))).toBe(0);
  });

  it("uses a changing jaw envelope and returns every target to neutral", () => {
    const face = new RecordingFace();
    const session = new AvatarLipSync(face);
    expect(session.source).toBe("jaw");
    session.update(0);
    const first = face.weights.get("aa") ?? 0;
    session.update(80);
    expect(face.weights.get("aa")).not.toBe(first);
    const writesBeforeStop = face.writes.length;
    session.stop();
    expect(session.active).toBe(false);
    expect([...face.weights.values()].every((weight) => weight === 0)).toBe(
      true,
    );
    session.update(200);
    expect(face.writes).toHaveLength(writesBeforeStop + 15);
  });

  it("rejects malformed provider timing and audio samples", () => {
    const face = new RecordingFace();
    expect(
      () =>
        new AvatarLipSync(face, {
          visemes: [{ viseme: "aa", startMs: 100, endMs: 20 }],
        }),
    ).toThrowError(/invalid/i);
    const audio = new AvatarLipSync(face, { audioEnergyAvailable: true });
    expect(() => audio.update(10, 2)).toThrowError(/energy/i);
    expect(() => audio.update(-1, 0.2)).toThrowError(/time/i);
  });
});
