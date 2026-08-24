export class ServerAudioPlayer {
  private player?: HTMLAudioElement;
  private objectUrl?: string;
  private settle?: () => void;

  /**
   * Prime browser audio while a click/tap still has transient user activation.
   * The generated response can arrive much later, after autoplay permission
   * would otherwise have expired.
   */
  unlock(): void {
    if (this.objectUrl || this.settle) return;
    const player = this.player ?? new Audio();
    this.player = player;
    player.src =
      "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQQAAAAAAAAA";
    player.volume = 1;
    void player
      .play()
      .then(() => {
        if (this.objectUrl || this.settle) return;
        player.pause();
        player.removeAttribute("src");
        player.load();
      })
      .catch(() => undefined);
  }

  stop(): void {
    this.player?.pause();
    this.player?.removeAttribute("src");
    this.player?.load();
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = undefined;
    const settle = this.settle;
    this.settle = undefined;
    settle?.();
  }

  async play(audio: Blob, onPlaying?: () => void): Promise<void> {
    this.stop();
    const objectUrl = URL.createObjectURL(audio);
    const player = this.player ?? new Audio();
    player.src = objectUrl;
    player.preload = "auto";
    player.volume = 1;
    this.objectUrl = objectUrl;
    this.player = player;
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        this.settle = undefined;
        player.onplaying = null;
        player.onended = null;
        player.onerror = null;
        if (this.objectUrl === objectUrl) this.objectUrl = undefined;
        if (this.player === player) {
          player.pause();
          player.removeAttribute("src");
          player.load();
        }
        URL.revokeObjectURL(objectUrl);
        if (error) reject(error);
        else resolve();
      };
      this.settle = () => finish();
      player.onplaying = () => onPlaying?.();
      player.onended = () => finish();
      player.onerror = () =>
        finish(new Error("The worker's generated voice could not be played."));
      void player
        .play()
        .catch(() =>
          finish(
            new Error(
              "Audio playback is blocked. Allow sound for this site and try again.",
            ),
          ),
        );
    });
  }
}
