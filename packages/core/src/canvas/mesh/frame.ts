import type { CanvasKit } from '@open-pencil/canvaskit'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  isMeshFrameCurrent,
  meshOfPaint,
  readMeshPaints,
  withMeshPaints,
  type MeshGradient,
  type MeshPaint
} from '@open-pencil/scene-graph/mesh'
import {
  stillContentKey,
  stillFrameEncoding,
  stillFramePixels
} from '@open-pencil/scene-graph/paints'
import type { Size } from '@open-pencil/scene-graph/primitives'
import { randomHex } from '@open-pencil/std/random'

import { getCanvasKit } from '#core/canvaskit'

import { drawMesh } from './fill'

/**
 * The still frame a mesh paint keeps as its image, which Figma and formats that only read images
 * show: `mesh` drawn at `pixels`, encoded as `stillFrameEncoding` picks. Null when CanvasKit
 * cannot make the surface or the encoding.
 */
export function drawMeshFrame(ck: CanvasKit, mesh: MeshGradient, pixels: Size): Uint8Array | null {
  const surface = ck.MakeSurface(pixels.width, pixels.height)
  if (!surface) return null
  try {
    const canvas = surface.getCanvas()
    canvas.clear(ck.TRANSPARENT)
    drawMesh(ck, canvas, mesh, pixels.width, pixels.height)
    surface.flush()
    const image = surface.makeImageSnapshot()
    try {
      const rgba = image.readPixels(0, 0, {
        width: pixels.width,
        height: pixels.height,
        colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul,
        colorSpace: ck.ColorSpace.SRGB
      })
      if (!rgba) return null
      const { type, quality } = stillFrameEncoding(rgba)
      const format = type === 'image/png' ? ck.ImageFormat.PNG : ck.ImageFormat.JPEG
      const bytes = image.encodeToBytes(format, Math.round((quality ?? 1) * 100))
      return bytes ? new Uint8Array(bytes) : null
    } finally {
      image.delete()
    }
  } finally {
    // `delete` leaves a raster surface's pixel buffer behind; `dispose` frees both.
    surface.dispose()
  }
}

/** The meshes `node`'s fills and strokes show. */
export function shownMeshes(node: SceneNode): MeshPaint[] {
  return [...node.fills, ...node.strokes].flatMap((paint) => {
    const mesh = meshOfPaint(node, paint)
    return mesh ? [mesh] : []
  })
}

/**
 * The mesh key each image was drawn for, by document, while this session draws them. Undo puts a
 * paint's recorded frame back but leaves the image as last drawn, so this outranks the record.
 */
const drawnFrames = new WeakMap<SceneGraph, Map<string, string>>()

function drawnFramesOf(graph: SceneGraph): Map<string, string> {
  let drawn = drawnFrames.get(graph)
  if (!drawn) {
    drawn = new Map()
    drawnFrames.set(graph, drawn)
  }
  return drawn
}

/** Whether `mesh`'s frame was drawn for its mesh at `node`'s size and is stored. */
export function isMeshFrameStored(graph: SceneGraph, node: SceneNode, mesh: MeshPaint): boolean {
  const drawn = drawnFrames.get(graph)?.get(mesh.image)
  return (
    isMeshFrameCurrent(mesh, node) &&
    graph.images.has(mesh.image) &&
    (drawn === undefined || drawn === mesh.frame?.key)
  )
}

/** Whether a layer other than `node` shows `image`, as a duplicate does until it is edited. */
function isSharedImage(graph: SceneGraph, node: SceneNode, image: string): boolean {
  for (const other of graph.getAllNodes()) {
    if (other.id === node.id) continue
    if ([...other.fills, ...other.strokes].some((paint) => paint.imageHash === image)) return true
  }
  return false
}

/**
 * Moves `mesh` on `node` to `image`, an image of its own whose frame is already stored, so its
 * new frame leaves other layers' frames as they are.
 */
function separateImage(graph: SceneGraph, node: SceneNode, mesh: MeshPaint, image: string): void {
  const rename = <T extends { imageHash?: string }>(paint: T): T =>
    paint.imageHash === mesh.image ? { ...paint, imageHash: image } : paint
  const fills = node.fills.map(rename)
  const strokes = node.strokes.map(rename)
  graph.updateNode(node.id, {
    fills,
    strokes,
    pluginData: withMeshPaints(node, [...fills, ...strokes], [{ image, mesh: mesh.mesh }])
  })
}

/**
 * Draws the frame of every mesh `node` shows whose frame is missing or out of date, stores it
 * under the paint's image, and records the mesh and size it was drawn for. Not an edit of its
 * own: the frame follows the mesh and size an edit set. Returns the images drawn.
 */
export function drawNodeMeshFrames(ck: CanvasKit, graph: SceneGraph, nodeId: string): string[] {
  // Outside any edit open when it runs, so no edit's undo puts back the frame drawn here.
  return graph.runOutsideEdits(() => drawFrames(ck, graph, nodeId))
}

function drawFrames(ck: CanvasKit, graph: SceneGraph, nodeId: string): string[] {
  const start = graph.getNode(nodeId)
  if (!start) return []
  const drawn: string[] = []
  for (const stale of shownMeshes(start)) {
    const node = graph.getNode(nodeId)
    if (!node || isMeshFrameStored(graph, node, stale)) continue
    const size = { width: node.width, height: node.height }
    // Drawn first, so a frame that fails to draw leaves the paint on the frame it has.
    const bytes = drawMeshFrame(ck, stale.mesh, stillFramePixels(size))
    if (!bytes) continue
    const shared = isSharedImage(graph, node, stale.image)
    const image = shared ? randomHex(20) : stale.image
    const key = stillContentKey(stale.mesh)
    graph.images.set(image, bytes)
    drawnFramesOf(graph).set(image, key)
    if (shared) separateImage(graph, node, stale, image)
    const now = graph.getNode(nodeId)
    if (!now) continue
    graph.updateNode(nodeId, {
      pluginData: withMeshPaints(
        now,
        [...now.fills, ...now.strokes],
        [{ image, mesh: stale.mesh, frame: { ...size, key } }]
      )
    })
    drawn.push(image)
  }
  return drawn
}

/** The layers under `roots`, roots included, or every layer of `graph` without them. */
function* layersUnder(graph: SceneGraph, roots?: readonly string[]): Iterable<SceneNode> {
  if (!roots) {
    yield* graph.getAllNodes()
    return
  }
  const stack = [...roots]
  for (let id = stack.pop(); id !== undefined; id = stack.pop()) {
    const node = graph.getNode(id)
    if (!node) continue
    yield node
    for (const child of node.childIds) stack.push(child)
  }
}

/** Layers with a mesh whose frame is missing or out of date: under `roots`, or anywhere. */
export function nodesWithStaleMeshFrames(graph: SceneGraph, roots?: readonly string[]): string[] {
  return [...layersUnder(graph, roots)].flatMap((node) =>
    readMeshPaints(node).length > 0 &&
    shownMeshes(node).some((mesh) => !isMeshFrameStored(graph, node, mesh))
      ? [node.id]
      : []
  )
}

/**
 * Draws every missing or outdated mesh frame in `graph`, so a document built or read without an
 * editor, such as a `.pen` file the CLI converts, keeps a still of each mesh for formats that
 * only read images. Only the layers under `roots` are looked at when given. CanvasKit is loaded
 * only when a frame needs drawing.
 */
export async function drawMeshFrames(graph: SceneGraph, roots?: readonly string[]): Promise<void> {
  const stale = nodesWithStaleMeshFrames(graph, roots)
  if (stale.length === 0) return
  const ck = await getCanvasKit()
  for (const id of stale) drawNodeMeshFrames(ck, graph, id)
}
