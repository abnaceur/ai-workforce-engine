import { spawn } from "node:child_process";

export interface ProcessRunOptions {
  readonly input?: Buffer;
  readonly timeoutMs?: number;
  readonly maxOutputBytes?: number;
}

export interface ProcessRunResult {
  readonly exitCode: number;
  readonly stdout: Buffer;
  readonly stderr: Buffer;
  readonly durationMs: number;
  readonly timedOut: boolean;
  readonly outputLimitExceeded: boolean;
}

export interface DockerCommandRunner {
  run(
    args: readonly string[],
    options?: ProcessRunOptions,
  ): Promise<ProcessRunResult>;
}

export class DockerCliRunner implements DockerCommandRunner {
  async run(
    args: readonly string[],
    options: ProcessRunOptions = {},
  ): Promise<ProcessRunResult> {
    const timeoutMs = options.timeoutMs ?? 30_000;
    const maxOutputBytes = options.maxOutputBytes ?? 1_048_576;
    const started = performance.now();
    return new Promise((resolve) => {
      const child = spawn("docker", [...args], {
        stdio: [options.input ? "pipe" : "ignore", "pipe", "pipe"],
      });
      const stdout: Buffer[] = [];
      const stderr: Buffer[] = [];
      let outputBytes = 0;
      let timedOut = false;
      let outputLimitExceeded = false;
      let settled = false;
      const finish = (exitCode: number): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({
          exitCode,
          stdout: Buffer.concat(stdout),
          stderr: Buffer.concat(stderr),
          durationMs: Math.round((performance.now() - started) * 100) / 100,
          timedOut,
          outputLimitExceeded,
        });
      };
      const append = (target: Buffer[], chunk: Buffer): void => {
        outputBytes += chunk.length;
        if (outputBytes > maxOutputBytes) {
          outputLimitExceeded = true;
          child.kill("SIGKILL");
          return;
        }
        target.push(chunk);
      };
      child.stdout?.on("data", (chunk: Buffer) => append(stdout, chunk));
      child.stderr?.on("data", (chunk: Buffer) => append(stderr, chunk));
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, timeoutMs);
      child.once("error", () => finish(127));
      child.once("close", (code) => finish(code ?? 1));
      if (options.input && child.stdin) child.stdin.end(options.input);
    });
  }
}
