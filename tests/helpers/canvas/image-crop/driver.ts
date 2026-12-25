import type { Page } from '@playwright/test'

import type { ImageCropEdit } from '@open-pencil/core'
import type { ImageCropLayout } from '@open-pencil/core/geometry'
import type { Fill, Stroke } from '@open-pencil/scene-graph'
import type { Rect, Vector } from '@open-pencil/scene-graph/primitives'

import { expect } from '#tests/e2e/fixtures'
import type { CanvasHelper } from '#tests/helpers/canvas'
import { pageScene, showView, type SceneName } from '#tests/helpers/canvas/page-scene'
import { propertyItem } from '#tests/helpers/properties'
import { pageModule } from '#tests/helpers/runner/browser/handle'

import type * as ImageCropScenes from './scene'

export type ImageCropScenePreset = Parameters<typeof ImageCropScenes.createImageCropScene>[2]
type CropSceneName = SceneName<typeof ImageCropScenes>

interface PaintProbe {
  imageHash?: string
  imageScaleMode?: Fill['imageScaleMode']
  imageTransform?: Fill['imageTransform']
}

/** The corners, clockwise from the top left, each handle sits on or between. */
const HANDLE_CORNERS = {
  'north-west': [0],
  'south-east': [2],
  east: [1, 2],
  west: [3, 0]
} as const
type CropHandle = keyof typeof HANDLE_CORNERS

function center(points: readonly Vector[]): Vector {
  const x = points.reduce((sum, point) => sum + point.x, 0) / points.length
  const y = points.reduce((sum, point) => sum + point.y, 0) / points.length
  return { x, y }
}

/** Builds crop fixtures, drives exact paint UI and the real canvas, and exposes read-only probes. */
export function imageCropDriver(page: () => Page, canvas: () => CanvasHelper) {
  const modulePath = '/tests/helpers/canvas/image-crop/scene.ts'
  const scenes = pageScene<typeof ImageCropScenes>(page, modulePath)

  async function sceneModule() {
    return pageModule<typeof ImageCropScenes>(page(), modulePath)
  }

  async function localPoint(nodeId: string, point: Vector): Promise<Vector> {
    const module = await sceneModule()
    return module.evaluate(
      (source, input) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        return source.imageCropLocalScreenPoint(store.graph, store.state, input.nodeId, input.point)
      },
      { nodeId, point }
    )
  }

  async function layout(): Promise<ImageCropLayout | null> {
    const module = await sceneModule()
    return module.evaluate((source) => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      return source.imageCropSceneLayout(store.graph, store.state)
    })
  }

  return {
    async show(
      preset: ImageCropScenePreset,
      view = { zoom: 2, panX: 110, panY: 80 }
    ): Promise<ImageCropScenes.ImageCropScene> {
      await showView(page(), view)
      const module = await sceneModule()
      const imageHash = await module.evaluate(async (source) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        return store.storeImage(await source.imageCropFixturePNG())
      })
      return scenes.build('createImageCropScene' satisfies CropSceneName, preset, imageHash)
    },

    async select(nodeId: string) {
      await page().evaluate((id) => window.openPencil?.getStore?.().select([id]), nodeId)
      await canvas().waitForRender()
    },

    async enterByDoubleClick(scene: ImageCropScenes.ImageCropScene) {
      await this.select(scene.nodeId)
      const point = await localPoint(scene.nodeId, { x: 90, y: 60 })
      await canvas().dblclick(point.x, point.y)
      await expect.poll(() => this.edit()).not.toBeNull()
    },

    async enterPickerPaint(paint: 'fills' | 'strokes', index: number): Promise<void> {
      const item = propertyItem(page(), paint, index)
      await item
        .getByRole('button', { name: paint === 'fills' ? 'Fill' : 'Stroke', exact: true })
        .click()
      await expect(page().getByTestId('fill-picker-image-scale-mode')).toBeVisible()
      await page().getByTestId('fill-picker-image-scale-mode').click()
      await page().getByRole('option', { name: 'Crop', exact: true }).click()
    },

    async enterExistingPickerCrop(paint: 'fills' | 'strokes', index: number): Promise<void> {
      const item = propertyItem(page(), paint, index)
      await item
        .getByRole('button', { name: paint === 'fills' ? 'Fill' : 'Stroke', exact: true })
        .click()
      await page().getByTestId('fill-picker-crop-image').click()
    },

    async selectCropAspectRatio(label: string, value: ImageCropEdit['aspectRatio']): Promise<void> {
      await page().getByTestId('fill-picker-crop-aspect-ratio').click()
      await page().getByRole('option', { name: label, exact: true }).click()
      await expect.poll(() => this.edit()).toMatchObject({ aspectRatio: value })
    },

    localPoint,
    layout,

    async viewportCenter() {
      const current = await layout()
      if (!current) throw new Error('Missing crop layout')
      return center(current.viewport)
    },

    /** A handle of the cropped layer, or the same place on the picture under it. */
    async handle(of: 'viewport' | 'image', handle: CropHandle): Promise<Vector> {
      const current = await layout()
      if (!current) throw new Error(`Missing crop handle ${handle}`)
      return center(HANDLE_CORNERS[handle].map((corner) => current[of][corner]))
    },

    box(nodeId: string): Promise<Rect> {
      return page().evaluate((id) => {
        const node = window.openPencil?.getStore?.().graph.getNode(id)
        if (!node) throw new Error('Missing crop node')
        return { x: node.x, y: node.y, width: node.width, height: node.height }
      }, nodeId)
    },

    async rotation(): Promise<Vector> {
      const current = await layout()
      if (!current) throw new Error('Missing crop rotation handle')
      return current.rotation
    },

    async corners(): Promise<readonly Vector[] | null> {
      const module = await sceneModule()
      return module.evaluate((source) => {
        const store = window.openPencil?.getStore?.()
        const edit = store?.state.imageCropEdit
        if (!store || !edit) return null
        return source.imageCropSceneCorners(store.graph, edit)
      })
    },

    edit(): Promise<ImageCropEdit | null> {
      return page().evaluate(() => window.openPencil?.getStore?.().state.imageCropEdit ?? null)
    },

    paints(nodeId: string): Promise<{
      fills: PaintProbe[]
      strokes: PaintProbe[]
    }> {
      return page().evaluate((id) => {
        const node = window.openPencil?.getStore?.().graph.getNode(id)
        const paint = (value: Fill | Stroke): PaintProbe => ({
          imageHash: value.imageHash,
          imageScaleMode: value.imageScaleMode,
          imageTransform: value.imageTransform
        })
        return {
          fills: node?.fills.map(paint) ?? [],
          strokes: node?.strokes.map(paint) ?? []
        }
      }, nodeId)
    },

    selectedIds(): Promise<string[]> {
      return page().evaluate(() => [...(window.openPencil?.getStore?.().state.selectedIds ?? [])])
    },

    async outsideClick(scene: ImageCropScenes.ImageCropScene) {
      const point = await localPoint(scene.outsideId, { x: 140, y: 100 })
      await canvas().click(point.x, point.y)
      await canvas().waitForRender()
    },

    async transferState(): Promise<ImageCropScenes.ImageCropTransferState> {
      const module = await sceneModule()
      return module.evaluate((source) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        return source.imageCropTransferState(store.graph)
      })
    },

    history(): Promise<{ canUndo: boolean; canRedo: boolean }> {
      return page().evaluate(() => {
        const undo = window.openPencil?.getStore?.().undo
        return { canUndo: undo?.canUndo ?? false, canRedo: undo?.canRedo ?? false }
      })
    },

    async removePaint(nodeId: string, paint: 'fills' | 'strokes', index: number) {
      await page().evaluate(
        ({ nodeId, paint, index }) => {
          const store = window.openPencil?.getStore?.()
          const node = store?.graph.getNode(nodeId)
          if (!store || !node) throw new Error('Missing crop node')
          store.graph.updateNode(nodeId, {
            [paint]: node[paint].filter((_, candidate) => candidate !== index)
          })
        },
        { nodeId, paint, index }
      )
      await canvas().waitForRender()
    },

    async hidePaints(nodeId: string, paint: 'fills' | 'strokes') {
      await page().evaluate(
        ({ nodeId, paint }) => {
          const store = window.openPencil?.getStore?.()
          const node = store?.graph.getNode(nodeId)
          if (!store || !node) throw new Error('Missing crop node')
          store.graph.updateNode(nodeId, {
            [paint]: node[paint].map((candidate) => ({ ...candidate, visible: false }))
          })
        },
        { nodeId, paint }
      )
      await canvas().waitForRender()
    },

    async switchPage(pageId: string) {
      await page().evaluate((id) => window.openPencil?.getStore?.().switchPage(id), pageId)
      await canvas().waitForRender()
    },

    async setReadOnly(readOnly: boolean) {
      await page().evaluate((value) => window.openPencil?.getStore?.().setReadOnly(value), readOnly)
      await canvas().waitForRender()
    }
  }
}

export function cropSourceCenter(corners: readonly Vector[]): Vector {
  if (corners.length !== 4) throw new Error('Expected four crop corners')
  return {
    x: (corners[0].x + corners[2].x) / 2,
    y: (corners[0].y + corners[2].y) / 2
  }
}
