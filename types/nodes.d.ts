// crowdedjs/nodes: drawing with WebGPURenderer.
import type { Material } from 'three';
import type { Node, NodeMaterial } from 'three/webgpu';
import type { CrowdMaterials } from './index.js';

export interface NodeMaterialsOptions {
  /** Moves the finished vertex; `p` is its place (vec3) in the space of the crowd. */
  position?: (p: Node) => Node;
  /** Supplies a node material of your own in place of the one that looks like `source`. */
  material?: (source: Material) => NodeMaterial;
}

/** For the `materials` option of `createCrowd`. */
export function nodeMaterials(options?: NodeMaterialsOptions): CrowdMaterials;
