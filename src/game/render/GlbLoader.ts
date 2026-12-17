// Fetches the GLBs that characters name (`model.glb.file`, meshopt + webp as pix's pipeline writes them) into Model.ts's cache.
// A file that fails to load is logged and skipped: that character keeps its procedural body.
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { CharacterDef } from '../../core/content/schema';
import { hasGlb, registerGlb } from './Model';

/** Every distinct GLB file the characters ask for. */
export function glbFiles(characters: Iterable<CharacterDef>): string[] {
  const files = new Set<string>();
  for (const c of characters) if (c.model?.glb) files.add(c.model.glb.file);
  return [...files];
}

/** Loads `files` (paths under the site base) in parallel. Resolves when all have settled; never rejects. */
export async function loadGlbs(files: string[], base = import.meta.env.BASE_URL): Promise<void> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  await Promise.all(
    files
      .filter((f) => !hasGlb(f))
      .map(async (file) => {
        try {
          const gltf = await loader.loadAsync(base + file);
          registerGlb(file, gltf.scene, gltf.animations);
        } catch (e) {
          console.warn(`model ${file} did not load, using the procedural body:`, e);
        }
      }),
  );
}
