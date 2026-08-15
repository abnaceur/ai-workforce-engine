import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { join, normalize } from "node:path";
import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const avatarRoot = fileURLToPath(
  new URL("../../assets/avatars", import.meta.url),
);
function avatarThumbnail(): Plugin {
  const relative = "mounir/thumbnail/mounir.webp";
  return {
    name: "1122-worker-avatar-thumbnail",
    configureServer(server) {
      server.middlewares.use("/avatars", (request, response, next) => {
        const requested = normalize(
          decodeURIComponent(request.url?.split("?")[0] ?? ""),
        ).replace(/^[/\\]+/, "");
        const path = join(avatarRoot, requested);
        if (
          !path.startsWith(avatarRoot) ||
          !existsSync(path) ||
          !statSync(path).isFile()
        )
          return next();
        response.setHeader("Content-Type", "image/webp");
        createReadStream(path).pipe(response);
      });
    },
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: `avatars/${relative}`,
        source: readFileSync(join(avatarRoot, relative)),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), avatarThumbnail()],
  publicDir: false,
  server: {
    port: 4174,
    proxy: {
      "/workers": {
        target: process.env.WORKFORCE_API_ORIGIN ?? "http://127.0.0.1:3000",
        changeOrigin: true,
      },
    },
  },
});
