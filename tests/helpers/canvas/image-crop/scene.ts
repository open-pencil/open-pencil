import { editedImageCrop, editedImageCropLayout, type ImageCropEdit } from '@open-pencil/core'
import {
  createSceneGeometry,
  imageCropCorners,
  type ViewportTransform
} from '@open-pencil/core/geometry'
import { SceneGraph, type Fill, type Stroke } from '@open-pencil/scene-graph'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { prepareGraphTransfer } from '@open-pencil/scene-graph/transfer'

export type ImageCropScenePreset =
  | 'workflow'
  | 'picker'
  | 'rectangle'
  | 'ellipse'
  | 'stroke'
  | 'sheared'

export interface ImageCropScene {
  nodeId: string
  outsideId: string
  secondPageId: string | null
  imageHash: string
}

export interface ImageCropTransferState {
  graph: string
  images: [hash: string, bytes: number[]][]
}

type CropState = ViewportTransform & { imageCropEdit?: ImageCropEdit | null }

const BASE_COLOR = { r: 0.04, g: 0.08, b: 0.14, a: 1 }
const CROP_TRANSFORM = {
  m00: 0.62,
  m01: 0,
  m02: 0.19,
  m10: 0,
  m11: 0.62,
  m12: 0.19
}
const VISUAL_TRANSFORM = {
  m00: 0.52,
  m01: 0,
  m02: 0.18,
  m10: 0,
  m11: 0.58,
  m12: 0.16
}
const SHEARED_TRANSFORM = {
  m00: -0.68,
  m01: 0.17,
  m02: 0.71,
  m10: 0.12,
  m11: 0.61,
  m12: 0.08
}

export async function imageCropFixturePNG(): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(96, 64)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Cannot create the image crop fixture')

  const colors = ['#ef4444', '#f59e0b', '#10b981', '#2563eb', '#a855f7', '#ec4899']
  for (let row = 0; row < 4; row++) {
    for (let column = 0; column < 6; column++) {
      context.fillStyle = colors[(column + row * 2) % colors.length]
      context.fillRect(column * 16, row * 16, 16, 16)
    }
  }
  context.strokeStyle = '#f8fafc'
  context.lineWidth = 2
  for (let x = 0; x <= 96; x += 16) {
    context.beginPath()
    context.moveTo(x, 0)
    context.lineTo(x, 64)
    context.stroke()
  }
  for (let y = 0; y <= 64; y += 16) {
    context.beginPath()
    context.moveTo(0, y)
    context.lineTo(96, y)
    context.stroke()
  }
  context.fillStyle = '#111827'
  context.fillRect(32, 20, 32, 24)
  context.fillStyle = '#f8fafc'
  context.fillRect(39, 27, 18, 10)

  return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer())
}

function imagePaint(
  imageHash: string,
  crop: boolean,
  transform: Fill['imageTransform'] = CROP_TRANSFORM
): Fill {
  return {
    type: 'IMAGE',
    color: BASE_COLOR,
    opacity: 1,
    visible: true,
    imageHash,
    imageScaleMode: crop ? 'CROP' : 'FILL',
    ...(crop ? { imageTransform: structuredClone(transform) } : {})
  }
}

function imageStroke(
  imageHash: string,
  crop: boolean,
  transform: Fill['imageTransform'] = CROP_TRANSFORM
): Stroke {
  return {
    ...imagePaint(imageHash, crop, transform),
    weight: 28,
    align: 'CENTER'
  }
}

function solid(r: number, g: number, b: number): Fill {
  return {
    type: 'SOLID',
    color: { r, g, b, a: 1 },
    opacity: 1,
    visible: true
  }
}

/** Builds one deterministic crop scene with image bytes already stored by the editor. */
export function createImageCropScene(
  graph: SceneGraph,
  pageId: string,
  preset: ImageCropScenePreset,
  imageHash: string
): ImageCropScene {
  const outside = graph.createNode('RECTANGLE', pageId, {
    name: 'Outside target',
    x: preset === 'workflow' || preset === 'picker' ? 250 : 740,
    y: preset === 'workflow' || preset === 'picker' ? 250 : 150,
    width: 150,
    height: 110,
    cornerRadius: 18,
    fills: [solid(0.9, 0.94, 0.99)]
  })

  let node
  let secondPageId: string | null = null
  if (preset === 'workflow' || preset === 'picker') {
    const crop = preset === 'workflow'
    const ancestor = graph.createNode('FRAME', pageId, {
      name: 'Rotated crop ancestor',
      x: 115,
      y: 75,
      width: 260,
      height: 210,
      rotation: -18,
      flipY: true
    })
    node = graph.createNode('RECTANGLE', ancestor.id, {
      name: 'Crop target',
      x: 35,
      y: 45,
      width: 180,
      height: 120,
      rotation: 24,
      flipX: true,
      fills: [imagePaint(imageHash, crop), imagePaint(imageHash, crop)],
      strokes: [imageStroke(imageHash, crop), imageStroke(imageHash, crop)]
    })
    if (preset === 'workflow') secondPageId = graph.addPage('Crop cleanup page').id
  } else if (preset === 'rectangle') {
    node = graph.createNode('RECTANGLE', pageId, {
      name: 'Rectangle crop',
      x: 160,
      y: 100,
      width: 260,
      height: 180,
      rotation: 16,
      fills: [imagePaint(imageHash, true, VISUAL_TRANSFORM)]
    })
  } else if (preset === 'ellipse') {
    node = graph.createNode('ELLIPSE', pageId, {
      name: 'Ellipse crop',
      x: 170,
      y: 90,
      width: 240,
      height: 180,
      rotation: -12,
      fills: [imagePaint(imageHash, true, VISUAL_TRANSFORM)]
    })
  } else if (preset === 'stroke') {
    node = graph.createNode('RECTANGLE', pageId, {
      name: 'Image stroke crop',
      x: 170,
      y: 100,
      width: 240,
      height: 170,
      cornerRadius: 34,
      fills: [solid(0.96, 0.96, 0.97)],
      strokes: [imageStroke(imageHash, true, VISUAL_TRANSFORM)]
    })
  } else {
    node = graph.createNode('RECTANGLE', pageId, {
      name: 'Sheared crop',
      x: 180,
      y: 110,
      width: 220,
      height: 160,
      rotation: 8,
      flipY: true,
      fills: [imagePaint(imageHash, true, SHEARED_TRANSFORM)]
    })
  }

  return { nodeId: node.id, outsideId: outside.id, secondPageId, imageHash }
}

export function imageCropLocalScreenPoint(
  graph: SceneGraph,
  state: ViewportTransform,
  nodeId: string,
  point: Vector
): Vector {
  const node = graph.getNode(nodeId)
  if (!node) throw new Error(`Missing crop scene node ${nodeId}`)
  return createSceneGeometry(graph).toScreen(node, point, state)
}

export function imageCropSceneLayout(graph: SceneGraph, state: CropState) {
  return editedImageCropLayout(graph, state.imageCropEdit, state)
}

export function imageCropSceneCorners(graph: SceneGraph, edit: ImageCropEdit) {
  const crop = editedImageCrop(graph, edit)
  return crop ? imageCropCorners(crop.transform, crop.node.width, crop.node.height) : null
}

function normalizeTransfer(value: unknown, nodeIds: ReadonlyMap<string, string>): unknown {
  if (typeof value === 'string') return nodeIds.get(value) ?? value
  if (value instanceof Uint8Array) return [...value]
  if (Array.isArray(value)) return value.map((entry) => normalizeTransfer(entry, nodeIds))
  if (value instanceof Map)
    return [...value].map(([key, entry]) => [
      normalizeTransfer(key, nodeIds),
      normalizeTransfer(entry, nodeIds)
    ])
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, normalizeTransfer(entry, nodeIds)])
    )
  return value
}

/** Stable serialization of everything a graph transfer carries, including every image byte. */
export function imageCropTransferState(graph: SceneGraph): ImageCropTransferState {
  const target = new SceneGraph()
  const plan = prepareGraphTransfer({
    source: graph,
    rootIds: [],
    dependencyPageIds: graph.getPages(true).map((page) => page.id),
    target,
    parentId: target.rootId
  })
  const originalIds = new Map(
    [...plan.nodeIds].map(([source, transferred]) => [transferred, source])
  )
  originalIds.set(target.rootId, graph.rootId)
  const { images, nodeIds: _nodeIds, ...transfer } = plan
  const imageBytes = [...images].map(([hash, bytes]) => [hash, [...bytes]] as [string, number[]])
  imageBytes.sort(([a], [b]) => {
    if (a < b) return -1
    if (a > b) return 1
    return 0
  })
  return {
    graph: JSON.stringify(normalizeTransfer(transfer, originalIds)),
    images: imageBytes
  }
}
