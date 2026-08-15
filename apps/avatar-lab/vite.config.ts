import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";

const avatarRoot = fileURLToPath(new URL("../../assets/avatars", import.meta.url));

function avatarAssets(): Plugin {
  const productionFiles = [
    "mounir/manifest.json",
    "mounir/outfits/manifest.json",
    "mounir/base/mounir-base.glb",
    "mounir/production/mounir-formal-suit-01.glb",
    "mounir/thumbnail/mounir.webp",
  ];
  return {
    name: "1122-avatar-assets",
    configureServer(server) {
      server.middlewares.use("/avatars", (request, response, next) => {
        const relative = normalize(decodeURIComponent(request.url?.split("?")[0] ?? "")).replace(/^[/\\]+/, "");
        const path = join(avatarRoot, relative);
        if (!path.startsWith(avatarRoot) || !existsSync(path) || !statSync(path).isFile()) return next();
        const mime = extname(path) === ".glb" ? "model/gltf-binary" : extname(path) === ".json" ? "application/json" : "image/webp";
        response.setHeader("Content-Type", mime);
        createReadStream(path).pipe(response);
      });
    },
    generateBundle() {
      for (const relative of productionFiles) this.emitFile({ type: "asset", fileName: `avatars/${relative}`, source: readFileSync(join(avatarRoot, relative)) });
    },
  };
}

export default defineConfig({
  plugins: [react(), avatarAssets()],
  publicDir: false,
  resolve: {
    alias: {
      "@1122/avatar-protocol": fileURLToPath(new URL("../../packages/avatar-protocol/src/index.ts", import.meta.url)),
      "@1122/avatar-core": fileURLToPath(new URL("../../packages/avatar-core/src/index.ts", import.meta.url)),
      "@1122/avatar-three": fileURLToPath(new URL("../../packages/avatar-three/src/index.ts", import.meta.url)),
      "@1122/avatar-react": fileURLToPath(new URL("../../packages/avatar-react/src/index.ts", import.meta.url)),
    },
  },
  server: { port: 1122, open: "/avatar-lab/mounir" },
});
