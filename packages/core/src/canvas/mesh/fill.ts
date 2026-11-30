import type { Canvas, CanvasKit, Paint, Shader, SkPicture } from '@open-pencil/canvaskit'
import type { Fill, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { tessellateMesh, type MeshGradient, type MeshPaint } from '@open-pencil/scene-graph/mesh'
import { isPluginDataEntry, OPEN_PENCIL_PLUGIN_DATA } from '@open-pencil/scene-graph/plugin-data'

import { ResourceCache } from '#core/cache/resource'
import { drawnColor } from '#core/canvas/renderer/colors'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'

/**
 * Steps each cell is split into along both axes. Colours blend in smoothstep steps that the
 * triangles draw as straight lines; at this many steps the difference stays under a quarter of a
 * colour level, however far the canvas zooms.
 */
const CELL_STEPS = 24

/** Meshes kept drawn between frames: one per mesh paint and layer size, a few spare. */
const MAX_CACHED_MESHES = 32

/** Mesh entries kept read, by their stored text, so a frame does not parse plugin data again. */
const MAX_READ_ENTRIES = 64

interface DrawnMesh {
  picture: SkPicture
  shader: Shader
}

/** What a renderer keeps of the mesh gradients it draws. */
export interface MeshCache {
  drawn: ResourceCache<string, DrawnMesh>
  read: ResourceCache<string, MeshPaint | null>
}

export function createMeshCache(): MeshCache {
  return {
    drawn: new ResourceCache({
      maxEntries: MAX_CACHED_MESHES,
      dispose: (mesh) => {
        mesh.shader.delete()
        mesh.picture.delete()
      }
    }),
    read: new ResourceCache({ maxEntries: MAX_READ_ENTRIES })
  }
}

export function releaseMeshCache(cache: MeshCache): void {
  cache.drawn.clear()
  cache.read.clear()
}

/**
 * The mesh `paint` of `node` draws, as `meshOfPaint` reads it, with each stored entry parsed once
 * while the renderer keeps it.
 */
export function drawnMeshOf(r: SkiaRenderer, node: SceneNode, paint: Fill): MeshPaint | null {
  if (paint.type !== 'IMAGE' || !paint.imageHash || !node.pluginData) return null
  for (const entry of node.pluginData) {
    if (!isPluginDataEntry(entry, OPEN_PENCIL_PLUGIN_DATA.mesh)) continue
    let mesh = r.meshes.read.get(entry.value)
    if (mesh === undefined) {
      mesh = OPEN_PENCIL_PLUGIN_DATA.mesh.decode(entry.value) ?? null
      r.meshes.read.set(entry.value, mesh)
    }
    if (mesh?.image === paint.imageHash) return mesh
  }
  return null
}

/**
 * Draws `mesh` across a `width` × `height` box at the canvas origin, in the colours it holds:
 * the triangles carry the colours, which `BlendMode.Dst` keeps over the paint's.
 */
export function drawMesh(
  ck: CanvasKit,
  canvas: Canvas,
  mesh: MeshGradient,
  width: number,
  height: number
): void {
  const { positions, colors, indices } = tessellateMesh(mesh, CELL_STEPS)
  for (let index = 0; index < positions.length; index += 2) {
    positions[index] *= width
    positions[index + 1] *= height
  }
  const vertices = ck.MakeVertices(ck.VertexMode.Triangles, positions, null, colors, indices)
  const paint = new ck.Paint()
  try {
    canvas.drawVertices(vertices, ck.BlendMode.Dst, paint)
  } finally {
    paint.delete()
    vertices.delete()
  }
}

/** The mesh's triangles in the layer's pixels, recorded once. */
function recordMesh(r: SkiaRenderer, mesh: MeshGradient, width: number, height: number): SkPicture {
  const recorder = new r.ck.PictureRecorder()
  try {
    drawMesh(r.ck, recorder.beginRecording(r.ck.LTRBRect(0, 0, width, height)), mesh, width, height)
    return recorder.finishRecordingAsPicture()
  } finally {
    recorder.delete()
  }
}

/**
 * Sets `paint`'s shader to `mesh` across `node` and returns whether it did. Colours are given to
 * Skia as the document's other paints are (`drawnColor`), so they blend in the document's space.
 */
export function applyMeshFill(
  r: SkiaRenderer,
  mesh: MeshGradient,
  node: SceneNode,
  graph: SceneGraph,
  paint: Paint
): boolean {
  const width = node.width
  const height = node.height
  if (!(width > 0 && height > 0)) return false
  const drawn = { ...mesh, colors: mesh.colors.map((color) => drawnColor(color, graph)) }
  const key = `${width}x${height}:${JSON.stringify(drawn)}`
  let cached = r.meshes.drawn.get(key)
  if (!cached) {
    const picture = recordMesh(r, drawn, width, height)
    const shader = picture.makeShader(
      r.ck.TileMode.Clamp,
      r.ck.TileMode.Clamp,
      r.ck.FilterMode.Linear,
      undefined,
      r.ck.LTRBRect(0, 0, width, height)
    )
    cached = { picture, shader }
    if (!r.meshes.drawn.set(key, cached)) {
      paint.setShader(shader)
      shader.delete()
      picture.delete()
      return true
    }
  }
  paint.setShader(cached.shader)
  return true
}
