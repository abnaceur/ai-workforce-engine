#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { NodeIO } from "@gltf-transform/core";

const [glbPath, textureName, imagePath] = process.argv.slice(2);
if (!glbPath || !textureName || !imagePath) {
  throw new Error("Usage: replace_glb_texture.mjs <avatar.glb> <texture-name> <image.png>");
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const document = await io.read(glbPath);
const texture = document
  .getRoot()
  .listTextures()
  .find((candidate) => candidate.getName() === textureName);
if (!texture) {
  throw new Error(`Texture not found in ${glbPath}: ${textureName}`);
}

texture.setImage(await readFile(imagePath)).setMimeType("image/png");
await io.write(glbPath, document);
console.log(`Replaced ${textureName} in ${glbPath}`);
