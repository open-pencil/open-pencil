import {
  createStillPaint,
  isStillFrameCurrent,
  readStillPaints,
  stillContentKey,
  stillPaintOf,
  withStillPaints
} from '../paints/stills'
import { OPEN_PENCIL_PLUGIN_DATA } from '../plugin-data/fields'
import type { Fill, SceneNode } from '../types'
import type { MeshGradient, MeshPaint } from './schema'

/** Every mesh a node's fills and strokes draw, whether or not a paint still shows it. */
export function readMeshPaints(node: Pick<SceneNode, 'pluginData'>): MeshPaint[] {
  return readStillPaints(node, OPEN_PENCIL_PLUGIN_DATA.mesh)
}

/**
 * The mesh a fill or stroke of `node` draws: an image paint whose image is a mesh's frame. Null
 * for any other paint, including one whose image was replaced, which then draws as that image.
 */
export function meshOfPaint(node: Pick<SceneNode, 'pluginData'>, paint: Fill): MeshPaint | null {
  return stillPaintOf(node, paint, OPEN_PENCIL_PLUGIN_DATA.mesh)
}

/**
 * The node's plugin data with `meshes` set by their image, keeping only meshes a fill or stroke
 * of `paints` still shows.
 */
export function withMeshPaints(
  node: Pick<SceneNode, 'pluginData'>,
  paints: readonly Fill[],
  meshes: readonly MeshPaint[] = []
): SceneNode['pluginData'] {
  return withStillPaints(node, paints, OPEN_PENCIL_PLUGIN_DATA.mesh, meshes)
}

/** A new paint that draws `mesh`, and the mesh entry it shows. */
export function createMeshPaint(mesh: MeshGradient): { paint: Fill; mesh: MeshPaint } {
  const { paint, image } = createStillPaint()
  return { paint, mesh: { image, mesh: structuredClone(mesh) } }
}

/** A short key that tells one mesh from another, which a drawn frame records. */
export function meshKey(mesh: MeshGradient): string {
  return stillContentKey(mesh)
}

/** Whether a mesh's frame was drawn for its mesh at the size its layer has now. */
export function isMeshFrameCurrent(
  paint: MeshPaint,
  size: { width: number; height: number }
): boolean {
  return isStillFrameCurrent(paint.frame, meshKey(paint.mesh), size)
}
