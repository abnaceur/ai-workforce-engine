import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";

export class AvatarGLBLoader {
  readonly loader = new GLTFLoader();
  load(url: string): Promise<GLTF> { return this.loader.loadAsync(url); }
}
