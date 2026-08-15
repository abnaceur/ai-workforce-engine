import type { AvatarState } from "@1122/avatar-protocol";

const TERMINAL_STATES = new Set<AvatarState>(["offline"]);

export class AvatarStateMachine {
  #state: AvatarState = "offline";
  get state(): AvatarState { return this.#state; }

  transition(next: AvatarState): { from: AvatarState; to: AvatarState } {
    const from = this.#state;
    if (from === next) return { from, to: next };
    if (TERMINAL_STATES.has(from) && next !== "loading" && next !== "entering") {
      throw new Error(`Avatar must load or enter before transitioning from ${from} to ${next}`);
    }
    this.#state = next;
    return { from, to: next };
  }

  reset(): void { this.#state = "offline"; }
}
