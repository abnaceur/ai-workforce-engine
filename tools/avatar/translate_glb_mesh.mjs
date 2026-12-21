#!/usr/bin/env node

import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { NodeIO } from "@gltf-transform/core";

const [glbPath, meshName, xText, yText, zText] = process.argv.slice(2);
if (!glbPath || !meshName || [xText, yText, zText].some((value) => value === undefined)) {
  throw new Error("Usage: translate_glb_mesh.mjs <avatar.glb> <mesh-name> <x> <y> <z>");
}
const offset = [Number(xText), Number(yText), Number(zText)];
if (!offset.every(Number.isFinite)) throw new Error("Translation values must be finite");

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const document = await io.read(glbPath);
const mesh = document
  .getRoot()
  .listMeshes()
  .find((candidate) => candidate.getName() === meshName);
if (!mesh) throw new Error(`Mesh not found in ${glbPath}: ${meshName}`);

for (const primitive of mesh.listPrimitives()) {
  const position = primitive.getAttribute("POSITION");
  if (!position) continue;
  for (let index = 0; index < position.getCount(); index += 1) {
    const value = position.getElement(index, []);
    position.setElement(index, [
      value[0] + offset[0],
      value[1] + offset[1],
      value[2] + offset[2],
    ]);
  }
}

await io.write(glbPath, document);
console.log(`Translated ${meshName} by ${offset.join(", ")} in ${glbPath}`);
