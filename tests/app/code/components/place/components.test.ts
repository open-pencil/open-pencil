import { afterEach, beforeEach, expect, test } from 'bun:test'

import { installCodeComponentRenderer } from '@open-pencil/core/code-components'
import { readCodeComponent } from '@open-pencil/scene-graph/code-components'
import { makeSceneGraph } from '@open-pencil/test-support/scene'

import { placeProjectComponents } from '@/app/code/components/place/components'
import { createEditorStore } from '@/app/editor/session/create'

/** The size each module of the project renders at; any other fails to. */
const SIZES: Partial<Record<string, [number, number]>> = {
  '/src/Button.tsx': [80, 40],
  '/src/Card.tsx': [320, 200],
  '/src/Badge.tsx': [48, 24]
}
const CENTRE = { x: 400, y: 300 }
let uninstall: () => void

beforeEach(() => {
  uninstall = installCodeComponentRenderer((component) => {
    const size = SIZES[component.module ?? '']
    if (!size) return Promise.reject(new Error('It needs a parent'))
    const layers = makeSceneGraph()
    layers.createNode('FRAME', layers.getPages()[0].id, { width: size[0], height: size[1] })
    return Promise.resolve({ layers, props: [] })
  })
})
afterEach(() => uninstall())

function open() {
  const editor = createEditorStore()
  const placed = () =>
    editor.graph
      .getChildren(editor.state.currentPageId)
      .map(({ x, y, width, height }) => ({ x, y, width, height }))
  return { editor, placed }
}

test('one goes to the centre of the view, and the next beside it', async () => {
  const { editor, placed } = open()
  await placeProjectComponents(editor, [{ module: '/src/Button.tsx' }], CENTRE)
  await placeProjectComponents(editor, [{ module: '/src/Card.tsx' }], CENTRE)
  expect(placed()).toEqual([
    { x: 360, y: 280, width: 80, height: 40 },
    { x: 480, y: 200, width: 320, height: 200 }
  ])
})

test('one dropped lands centred where it was, over what is there', async () => {
  const { editor, placed } = open()
  for (let i = 0; i < 2; i++) {
    await placeProjectComponents(editor, [{ module: '/src/Button.tsx' }], CENTRE, { dropped: true })
  }
  expect(placed().map(({ x, y }) => [x, y])).toEqual([
    [360, 280],
    [360, 280]
  ])
})

test('several are placed apart in one undo step, without those that do not render', async () => {
  const { editor, placed } = open()
  const modules = ['/src/Button.tsx', '/src/Part.tsx', '/src/Card.tsx', '/src/Badge.tsx']
  const { ids, failed } = await placeProjectComponents(
    editor,
    modules.map((module) => ({ module })),
    CENTRE
  )
  expect(
    ids.map((id) => {
      const node = editor.graph.getNode(id)
      return node && readCodeComponent(node)?.module
    })
  ).toEqual(['/src/Button.tsx', '/src/Card.tsx', '/src/Badge.tsx'])
  expect(failed.map(({ component }) => component.module)).toEqual(['/src/Part.tsx'])
  expect([...editor.state.selectedIds]).toEqual(ids)

  const boxes = placed()
  const overlapping = boxes.filter((a, i) =>
    boxes.some(
      (b, j) =>
        i !== j &&
        a.x < b.x + b.width &&
        b.x < a.x + a.width &&
        a.y < b.y + b.height &&
        b.y < a.y + a.height
    )
  )
  expect(overlapping).toEqual([])

  editor.undoAction()
  expect(placed()).toEqual([])
  editor.redoAction()
  expect(placed()).toEqual(boxes)
})
