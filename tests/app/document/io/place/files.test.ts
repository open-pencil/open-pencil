import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import { installCodeComponentRenderer } from '@open-pencil/core/code-components'
import { makeSceneGraph } from '@open-pencil/test-support/scene'

import { placeFiles } from '@/app/document/io/place'
import { createEditorStore } from '@/app/editor/session/create'
import { toast } from '@/app/shell/ui'

let uninstall: () => void
let rendering: () => Promise<void>

beforeEach(() => {
  rendering = () => Promise.resolve()
  uninstall = installCodeComponentRenderer(async () => {
    await rendering()
    const layers = makeSceneGraph()
    layers.createNode('FRAME', layers.getPages()[0].id, { width: 80, height: 40 })
    return { layers, props: [] }
  })
})
afterEach(() => uninstall())

const component = (name: string) => new File(['<template><button /></template>'], name)

test('component files alone land on the page they were placed on', async () => {
  const editor = createEditorStore()
  const page = editor.state.currentPageId
  const second = editor.graph.addPage('Second').id
  // The person turns to another page while the first component renders.
  rendering = () => {
    editor.state.currentPageId = second
    return Promise.resolve()
  }

  await placeFiles(editor, [component('One.vue'), component('Two.vue')], { x: 10, y: 20 })

  expect(editor.graph.getChildren(page).map(({ x, y }) => [x, y])).toEqual([
    [10, 20],
    [130, 20]
  ])
  expect(editor.graph.getChildren(second)).toEqual([])
  editor.dispose()
})

test('a component file that does not render is reported', async () => {
  const editor = createEditorStore()
  const shown = spyOn(toast, 'error').mockImplementation(() => undefined)
  const logged = spyOn(console, 'error').mockImplementation(() => undefined)
  rendering = () => Promise.reject(new Error('It needs a parent'))
  try {
    await placeFiles(editor, [component('Broken.vue')], { x: 0, y: 0 })
    expect(shown.mock.calls.map(([message]) => message)).toEqual([
      expect.stringContaining('It needs a parent')
    ])
  } finally {
    shown.mockRestore()
    logged.mockRestore()
    editor.dispose()
  }
})
