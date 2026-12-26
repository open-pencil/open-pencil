import { afterEach, describe, expect, test } from 'bun:test'

import { defineComponent, h, reactive } from 'vue'

import {
  createDefaultEditorState,
  createEditor,
  imageCropPaintIdentity,
  inheritImageCropPaintIdentity,
  type Editor
} from '@open-pencil/core'
import { SceneGraph, type Effect, type Fill, type Stroke } from '@open-pencil/scene-graph'
import { reconcileVariableBindings } from '@open-pencil/scene-graph/variables'
import { createTestRenderer, hostNode } from '@open-pencil/test-support/vue/renderer'
import { applyStrokePaint } from '@open-pencil/vue/controls/color-model'
import { useEditorPropertyList } from '@open-pencil/vue/controls/property-list'

import { provideEditor } from '#vue/editor/context'

let editor: Editor
let unmount: (() => void) | undefined

afterEach(() => {
  unmount?.()
  editor.dispose()
})

const SHADOW: Effect = {
  type: 'DROP_SHADOW',
  color: { r: 0, g: 0, b: 0, a: 1 },
  offset: { x: 0, y: 0 },
  radius: 0,
  spread: 0,
  visible: true,
  blendMode: 'NORMAL',
  showShadowBehindNode: false
}
const CROP_IMAGE_TRANSFORM = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }

/** The Effects list of a selected layer with two shadows bound to Size: twice it, then once. */
function mountEffects() {
  const graph = new SceneGraph()
  graph.addCollection({
    id: 'theme',
    name: 'Theme',
    modes: [{ modeId: 'base', name: 'Base' }],
    defaultModeId: 'base',
    variableIds: []
  })
  graph.addVariable({
    id: 'size',
    name: 'Size',
    type: 'FLOAT',
    collectionId: 'theme',
    valuesByMode: { base: 4 },
    description: '',
    hiddenFromPublishing: false
  })
  editor = createEditor({
    graph,
    state: reactive(createDefaultEditorState(graph.getPages()[0].id))
  })
  const layer = graph.createNode('RECTANGLE', editor.state.currentPageId, {
    effects: [SHADOW, SHADOW],
    boundVariables: { 'effects/0/radius': 'size', 'effects/1/radius': 'size' },
    variableBindingScales: { 'effects/0/radius': 2 }
  })
  reconcileVariableBindings(graph)
  editor.select([layer.id])
  let list: ReturnType<typeof useEditorPropertyList<'effects'>> | undefined
  const Control = defineComponent({
    setup() {
      list = useEditorPropertyList('effects')
      return () => h('div')
    }
  })
  const app = createTestRenderer().createApp(
    defineComponent({
      setup() {
        provideEditor(editor)
        return () => h(Control)
      }
    })
  )
  app.mount(hostNode())
  unmount = () => app.unmount()
  if (!list) throw new Error('Expected the Effects list')
  const resolvedRadii = () => {
    reconcileVariableBindings(graph)
    return (graph.getNode(layer.id)?.effects ?? []).map((effect) => effect.radius)
  }
  return { list, resolvedRadii }
}

function mountPaintList<K extends 'fills' | 'strokes'>(
  propKey: K,
  paints: K extends 'fills' ? Fill[] : Stroke[]
) {
  const graph = new SceneGraph()
  editor = createEditor({
    graph,
    state: reactive(createDefaultEditorState(graph.getPages()[0].id))
  })
  const node = graph.createNode('RECTANGLE', editor.state.currentPageId, {
    [propKey]: paints
  })
  editor.select([node.id])
  let list: ReturnType<typeof useEditorPropertyList<K>> | undefined
  const Control = defineComponent({
    setup() {
      list = useEditorPropertyList(propKey)
      return () => h('div')
    }
  })
  const app = createTestRenderer().createApp(
    defineComponent({
      setup() {
        provideEditor(editor)
        return () => h(Control)
      }
    })
  )
  app.mount(hostNode())
  unmount = () => app.unmount()
  if (!list) throw new Error('Expected the paint list')
  return { list, node }
}

describe('the Effects list', () => {
  test('a removed shadow takes its binding constant with it', () => {
    const { list, resolvedRadii } = mountEffects()
    expect(resolvedRadii()).toEqual([8, 4])

    list.actions.remove(0)

    expect(resolvedRadii()).toEqual([4])
  })

  test('a moved shadow keeps its binding constant', () => {
    const { list, resolvedRadii } = mountEffects()

    list.actions.reorder(0, 1)

    expect(resolvedRadii()).toEqual([4, 8])
  })
})

describe('paint list replacements', () => {
  test('carries crop identity through the final PropertyList clone', () => {
    const crop: Fill = {
      type: 'IMAGE',
      color: { r: 0, g: 0, b: 0, a: 1 },
      opacity: 1,
      visible: true,
      imageHash: 'crop',
      imageScaleMode: 'CROP',
      imageTransform: CROP_IMAGE_TRANSFORM
    }
    const { list, node } = mountPaintList('fills', [crop])
    const source = node.fills[0]
    if (!source) throw new Error('Missing crop fill')
    const identity = imageCropPaintIdentity(source)
    const replacement: Fill = {
      ...crop,
      imageTransform: { ...CROP_IMAGE_TRANSFORM, m02: 0.25 }
    }
    let prepared: Fill | undefined

    list.actions.update(0, replacement, (_source, cloned) => {
      prepared = inheritImageCropPaintIdentity(source, cloned)
      return prepared
    })

    expect(prepared && imageCropPaintIdentity(prepared)).toBe(identity)
    expect(imageCropPaintIdentity(node.fills[0] as Fill)).toBe(identity)
    expect(node.fills[0]).not.toBe(replacement)
  })

  test('carries crop identity through stroke paint conversion and the PropertyList clone', () => {
    const crop: Stroke = {
      type: 'IMAGE',
      color: { r: 0, g: 0, b: 0, a: 1 },
      opacity: 1,
      visible: true,
      imageHash: 'crop',
      imageScaleMode: 'CROP',
      imageTransform: CROP_IMAGE_TRANSFORM,
      weight: 4,
      align: 'CENTER'
    }
    const replacement: Fill = {
      ...crop,
      imageTransform: { ...CROP_IMAGE_TRANSFORM, m02: 0.25 }
    }
    const { list, node } = mountPaintList('strokes', [crop])
    const source = node.strokes[0]
    if (!source) throw new Error('Missing crop stroke')
    const identity = imageCropPaintIdentity(source)

    list.actions.update(0, applyStrokePaint(source, replacement), (_current, cloned) =>
      inheritImageCropPaintIdentity(source, cloned)
    )

    expect(imageCropPaintIdentity(node.strokes[0] as Stroke)).toBe(identity)
    expect(node.strokes[0]).toMatchObject({ imageTransform: { m02: 0.25 }, weight: 4 })
  })
})
