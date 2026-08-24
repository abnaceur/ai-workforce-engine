import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const avatarRoot = fileURLToPath(
  new URL("../../assets/avatars", import.meta.url),
);
function avatarAssets(): Plugin {
  const productionFiles = [
    "mounir/manifest.json",
    "mounir/avatar.json",
    "mounir/outfits/manifest.json",
    "mounir/outfits/white-thobe/outfit.json",
    "mounir/outfits/white-thobe/avatar.glb",
    "mounir/previews/front.png",
    "mounir/thumbnail/moneer.png",
    "maghreb-1122/manifest.json",
    "maghreb-1122/avatar.json",
    "maghreb-1122/outfits/manifest.json",
    "maghreb-1122/outfits/black-1122-tshirt/outfit.json",
    "maghreb-1122/outfits/black-1122-tshirt/avatar.glb",
    "maghreb-1122/previews/front.png",
    "maghreb-1122/thumbnail/maghreb-1122.png",
    "mrh-raouf/manifest.json",
    "mrh-raouf/avatar.json",
    "mrh-raouf/outfits/manifest.json",
    "mrh-raouf/outfits/black-embroidered/outfit.json",
    "mrh-raouf/outfits/black-embroidered/avatar.glb",
    "mrh-raouf/previews/front.png",
    "mrh-raouf/thumbnail/mrh-raouf.png",
    "kai-1122/manifest.json",
    "kai-1122/avatar.json",
    "kai-1122/outfits/manifest.json",
    "kai-1122/outfits/navy-1122-hoodie/outfit.json",
    "kai-1122/outfits/navy-1122-hoodie/avatar.glb",
    "kai-1122/previews/front.png",
    "kai-1122/thumbnail/kai-1122.png",
    "layla-hijab/manifest.json",
    "layla-hijab/avatar.json",
    "layla-hijab/outfits/manifest.json",
    "layla-hijab/outfits/modest-hijab/outfit.json",
    "layla-hijab/outfits/modest-hijab/avatar.glb",
    "layla-hijab/previews/front.png",
    "layla-hijab/thumbnail/layla-hijab.png",
    "amara-africa/manifest.json",
    "amara-africa/avatar.json",
    "amara-africa/outfits/manifest.json",
    "amara-africa/outfits/business-suit/outfit.json",
    "amara-africa/outfits/business-suit/avatar.glb",
    "amara-africa/previews/front.png",
    "amara-africa/thumbnail/amara-africa.png",
  ];
  return {
    name: "1122-worker-avatar-assets",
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
        const mime =
          extname(path) === ".glb"
            ? "model/gltf-binary"
            : extname(path) === ".json"
              ? "application/json"
              : extname(path) === ".png"
                ? "image/png"
                : "image/webp";
        response.setHeader("Content-Type", mime);
        createReadStream(path).pipe(response);
      });
    },
    generateBundle() {
      for (const relative of productionFiles)
        this.emitFile({
          type: "asset",
          fileName: `avatars/${relative}`,
          source: readFileSync(join(avatarRoot, relative)),
        });
    },
  };
}

export default defineConfig({
  plugins: [react(), avatarAssets()],
  publicDir: false,
  resolve: {
    alias: {
      "@1122/avatar-protocol": fileURLToPath(
        new URL("../../packages/avatar-protocol/src/index.ts", import.meta.url),
      ),
      "@1122/avatar-core": fileURLToPath(
        new URL("../../packages/avatar-core/src/index.ts", import.meta.url),
      ),
      "@1122/avatar-three": fileURLToPath(
        new URL("../../packages/avatar-three/src/index.ts", import.meta.url),
      ),
      "@1122/avatar-react": fileURLToPath(
        new URL("../../packages/avatar-react/src/index.ts", import.meta.url),
      ),
    },
  },
  server: {
    port: 4174,
    proxy: apiProxy(),
  },
  preview: {
    port: 4174,
    proxy: apiProxy(),
  },
});

function apiProxy() {
  const target = process.env.WORKFORCE_API_ORIGIN ?? "http://127.0.0.1:3000";
  return Object.fromEntries(
    [
      "/workers",
      "/domains",
      "/skills",
      "/worker-creation",
      "/worker-templates",
      "/settings",
    ].map((prefix) => [prefix, { target, changeOrigin: true }]),
  );
}
