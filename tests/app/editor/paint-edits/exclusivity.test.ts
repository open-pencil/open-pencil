import { afterEach, describe, expect, test } from 'bun:test'

import { toUint8Array } from 'js-base64'
import { effectScope, nextTick, ref } from 'vue'

import { activatePaintEdit } from '@open-pencil/core'
import { SceneGraph, type Fill } from '@open-pencil/scene-graph'
import { uniformMesh } from '@open-pencil/scene-graph/mesh'

import { setActiveEditorStore, useActiveEditorStoreRef } from '@/app/editor/active-store'
import { useBlurRampEditing } from '@/app/editor/paint-edits/blur-ramp'
import { createEditorStore, type EditorStore } from '@/app/editor/session'
import { useGradientEditing } from '@/components/fill-picker/edit/gradient'
import { useMeshEditing } from '@/components/fill-picker/edit/mesh'
import { useShaderEditing } from '@/components/fill-picker/shader/shader-edit'

const COLOR = { r: 0.2, g: 0.4, b: 0.8, a: 1 }
const GRADIENT: Fill = {
  type: 'GRADIENT_LINEAR',
  color: COLOR,
  opacity: 1,
  visible: true,
  gradientTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
  gradientStops: [
    { color: COLOR, position: 0 },
    { color: { r: 1, g: 1, b: 1, a: 1 }, position: 1 }
  ]
}
const PNG = toUint8Array(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
)
const CROP: Fill = {
  type: 'IMAGE',
  color: COLOR,
  opacity: 1,
  visible: true,
  imageHash: 'crop-photo',
  imageScaleMode: 'CROP',
  imageTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
}

const stores: EditorStore[] = []
const activeStore = useActiveEditorStoreRef()
const previousActiveStore = activeStore.value
afterEach(() => {
  activeStore.value = previousActiveStore
  for (const store of stores.splice(0)) store.dispose()
})

function setup(fills: Fill[] = [structuredClone(GRADIENT)]) {
  const graph = new SceneGraph()
  graph.images.set('crop-photo', PNG)
  const node = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    width: 160,
    height: 100,
    fills,
    effects: [
      {
        type: 'LAYER_BLUR',
        color: { r: 0, g: 0, b: 0, a: 0 },
        offset: { x: 0, y: 0 },
        radius: 12,
        spread: 0,
        visible: true,
        progressive: {
          startRadius: 2,
          startOffset: { x: 0.5, y: 0 },
          endOffset: { x: 0.5, y: 1 }
        }
      }
    ]
  })
  const store = createEditorStore(graph)
  stores.push(store)
  store.select([node.id])
  setActiveEditorStore(store)
  return { store, node }
}

function activeCrop(store: EditorStore, nodeId: string) {
  store.state.imageCropEdit = {
    nodeId,
    paint: 'fills',
    index: 0,
    imageHash: 'crop-photo',
    aspectRatio: 'free'
  }
}

describe('paint edit exclusivity', () => {
  test('gradient and mesh activation keep invalid-paint guards', () => {
    const { store, node } = setup([{ type: 'SOLID', color: COLOR, visible: true, opacity: 1 }])
    const gradients = useGradientEditing()
    const meshes = useMeshEditing()

    gradients.setOpen(gradients.target([node.id], 'fills', 0), true)
    meshes.setOpen(meshes.target([node.id], 'fills', 0), true)

    expect(store.state.gradientEdit).toBeNull()
    expect(store.state.meshEdit).toBeNull()
  })

  test('gradient activation closes crop mode', () => {
    const { store, node } = setup()
    activeCrop(store, node.id)
    const editing = useGradientEditing()

    editing.setOpen(editing.target([node.id], 'fills', 0), true)

    expect(store.state.gradientEdit).not.toBeNull()
    expect(store.state.imageCropEdit).toBeNull()
  })

  test('mesh activation closes crop mode', () => {
    const { store, node } = setup([{ type: 'SOLID', color: COLOR, visible: true, opacity: 1 }])
    store.setMeshPaint(
      [node.id],
      'fills',
      0,
      uniformMesh(2, 2, () => COLOR)
    )
    activeCrop(store, node.id)
    const editing = useMeshEditing()

    editing.setOpen(editing.target([node.id], 'fills', 0), true)

    expect(store.state.meshEdit).not.toBeNull()
    expect(store.state.imageCropEdit).toBeNull()
  })

  test('shader activation closes crop mode', () => {
    const { store, node } = setup()
    activeCrop(store, node.id)
    const scope = effectScope()

    scope.run(() => useShaderEditing(() => ({ list: 'fills', index: 0 }), ref<number | null>(0)))

    expect(store.state.shaderEdit).not.toBeNull()
    expect(store.state.imageCropEdit).toBeNull()
    scope.stop()
  })

  test('progressive blur activation closes crop mode', async () => {
    const { store, node } = setup()
    activeCrop(store, node.id)
    const expanded = ref<number | null>(null)
    const scope = effectScope()
    scope.run(() => useBlurRampEditing(expanded))
    expanded.value = 0
    await nextTick()

    expect(store.state.blurRampEdit).not.toBeNull()
    expect(store.state.imageCropEdit).toBeNull()
    scope.stop()
  })

  test('an unchanged expanded blur does not reclaim canvas ownership from crop', async () => {
    const { store, node } = setup([structuredClone(CROP)])
    const expanded = ref<number | null>(null)
    const scope = effectScope()
    scope.run(() => useBlurRampEditing(expanded))
    expanded.value = 0
    await nextTick()
    expect(store.state.blurRampEdit).not.toBeNull()

    activatePaintEdit(store.state, {
      kind: 'image-crop',
      edit: {
        nodeId: node.id,
        paint: 'fills',
        index: 0,
        imageHash: 'crop-photo',
        aspectRatio: 'free'
      }
    })
    await nextTick()

    expect(store.state.imageCropEdit).not.toBeNull()
    expect(store.state.blurRampEdit).toBeNull()

    store.graph.updateNode(node.id, { name: 'Unrelated paint update' })
    await nextTick()
    expect(store.state.imageCropEdit).not.toBeNull()
    expect(store.state.blurRampEdit).toBeNull()

    const effect = store.graph.getNode(node.id)?.effects[0]
    if (!effect) throw new Error('missing blur effect')
    store.graph.updateNode(node.id, {
      effects: [{ ...effect, radius: effect.radius + 1 }]
    })
    await nextTick()

    expect(store.state.blurRampEdit).not.toBeNull()
    expect(store.state.imageCropEdit).toBeNull()
    scope.stop()
  })
})
