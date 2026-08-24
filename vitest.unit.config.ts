import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@1122/approvals": fileURLToPath(
        new URL("./packages/approvals/src/index.ts", import.meta.url),
      ),
      "@1122/agent-runtime": fileURLToPath(
        new URL("./packages/agent-runtime/src/index.ts", import.meta.url),
      ),
      "@1122/codex-adapter": fileURLToPath(
        new URL("./packages/codex-adapter/src/index.ts", import.meta.url),
      ),
      "@1122/auth": fileURLToPath(
        new URL("./packages/auth/src/index.ts", import.meta.url),
      ),
      "@1122/config": fileURLToPath(
        new URL("./packages/config/src/index.ts", import.meta.url),
      ),
      "@1122/chat": fileURLToPath(
        new URL("./packages/chat/src/index.ts", import.meta.url),
      ),
      "@1122/conversations": fileURLToPath(
        new URL("./packages/conversations/src/index.ts", import.meta.url),
      ),
      "@1122/database": fileURLToPath(
        new URL("./packages/database/src/index.ts", import.meta.url),
      ),
      "@1122/events": fileURLToPath(
        new URL("./packages/events/src/index.ts", import.meta.url),
      ),
      "@1122/knowledge": fileURLToPath(
        new URL("./packages/knowledge/src/index.ts", import.meta.url),
      ),
      "@1122/meeting-protocol": fileURLToPath(
        new URL("./packages/meeting-protocol/src/index.ts", import.meta.url),
      ),
      "@1122/meeting-audio": fileURLToPath(
        new URL("./packages/meeting-audio/src/index.ts", import.meta.url),
      ),
      "@1122/meeting-turns": fileURLToPath(
        new URL("./packages/meeting-turns/src/index.ts", import.meta.url),
      ),
      "@1122/meeting-avatar": fileURLToPath(
        new URL("./packages/meeting-avatar/src/index.ts", import.meta.url),
      ),
      "@1122/meeting-screen-share": fileURLToPath(
        new URL(
          "./packages/meeting-screen-share/src/index.ts",
          import.meta.url,
        ),
      ),
      "@1122/jitsi-adapter": fileURLToPath(
        new URL("./packages/jitsi-adapter/src/index.ts", import.meta.url),
      ),
      "@1122/memory": fileURLToPath(
        new URL("./packages/memory/src/index.ts", import.meta.url),
      ),
      "@1122/skills": fileURLToPath(
        new URL("./packages/skills/src/index.ts", import.meta.url),
      ),
      "@1122/speech": fileURLToPath(
        new URL("./packages/speech/src/index.ts", import.meta.url),
      ),
      "@1122/voice-conversation": fileURLToPath(
        new URL("./packages/voice-conversation/src/index.ts", import.meta.url),
      ),
      "@1122/task-protocol": fileURLToPath(
        new URL("./packages/task-protocol/src/index.ts", import.meta.url),
      ),
      "@1122/task-core": fileURLToPath(
        new URL("./packages/task-core/src/index.ts", import.meta.url),
      ),
      "@1122/task-queue": fileURLToPath(
        new URL("./packages/task-queue/src/index.ts", import.meta.url),
      ),
      "@1122/tools": fileURLToPath(
        new URL("./packages/tools/src/index.ts", import.meta.url),
      ),
      "@1122/workstation-client": fileURLToPath(
        new URL("./packages/workstation-client/src/index.ts", import.meta.url),
      ),
      "@1122/workspace": fileURLToPath(
        new URL("./packages/workspace/src/index.ts", import.meta.url),
      ),
      "@1122/workstation-manager": fileURLToPath(
        new URL("./apps/workstation-manager/src/index.ts", import.meta.url),
      ),
      "@1122/worker-protocol": fileURLToPath(
        new URL("./packages/worker-protocol/src/index.ts", import.meta.url),
      ),
      "@1122/worker-core": fileURLToPath(
        new URL("./packages/worker-core/src/index.ts", import.meta.url),
      ),
      "@1122/avatar-protocol": fileURLToPath(
        new URL("./packages/avatar-protocol/src/index.ts", import.meta.url),
      ),
      "@1122/avatar-registry": fileURLToPath(
        new URL("./packages/avatar-registry/src/index.ts", import.meta.url),
      ),
      "@1122/avatar-core": fileURLToPath(
        new URL("./packages/avatar-core/src/index.ts", import.meta.url),
      ),
      "@1122/avatar-three": fileURLToPath(
        new URL("./packages/avatar-three/src/index.ts", import.meta.url),
      ),
      "@1122/avatar-react": fileURLToPath(
        new URL("./packages/avatar-react/src/index.ts", import.meta.url),
      ),
    },
  },
  test: {
    include: ["tests/*.test.ts"],
  },
});
