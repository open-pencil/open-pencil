import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { savedGlyphs } from '#core-tests/helpers/saved-glyphs'

import type { Surface } from '@open-pencil/canvaskit'
import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { FigmaAPI } from '@open-pencil/core/figma-api'
import { OpenPencilAPI } from '@open-pencil/core/openpencil-api'
import { SceneGraph } from '@open-pencil/scene-graph'

let renderer: SkiaRenderer
let surface: Surface

beforeAll(async () => {
  const ck = await getCanvasKit()
  const made = ck.MakeSurface(64, 64)
  if (!made) {
    throw new Error('Could not create CanvasKit surface')
  }
  surface = made
  renderer = new SkiaRenderer(ck, surface)
})

afterAll(() => surface.delete())

describe('openpencil getFontStatus', () => {
  test('reports the text open on the canvas as laid out live, not from its saved glyphs', () => {
    const graph = new SceneGraph()
    const node = graph.createNode('TEXT', graph.getPages()[0].id, {
      text: 'Hello',
      fontFamily: 'Acme Condensed',
      fontWeight: 400,
      derivedTextGlyphs: savedGlyphs('Hello')
    })
    const figma = new FigmaAPI(graph)
    figma.setRenderer(renderer)
    const statuses = () =>
      new OpenPencilAPI(figma).getFontStatus().issues.map((issue) => issue.status)

    expect(statuses()).toEqual(['saved-glyphs'])
    renderer.editingTextId = node.id
    try {
      expect(statuses()).not.toContain('saved-glyphs')
    } finally {
      renderer.editingTextId = null
    }
  })
})
