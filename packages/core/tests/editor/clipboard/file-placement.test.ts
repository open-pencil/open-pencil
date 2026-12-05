import { describe, expect, test } from 'bun:test'

import { createDocumentGraph, createEditor, PlacementDestinationError } from '@open-pencil/core'
import { expectDefined } from '@open-pencil/test-support/assert'

function svgFile(name = 'mark.svg', width = 40, height = 20) {
  return new File(
    [
      `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#f00"/></svg>`
    ],
    name,
    { type: 'image/svg+xml' }
  )
}

function deferredSVG() {
  const read = Promise.withResolvers<true>()
  const file = svgFile()
  const text = file.text.bind(file)
  file.text = async () => {
    await read.promise
    return text()
  }
  return { file, finishRead: () => read.resolve(true) }
}

describe('dropped file placement', () => {
  test('places files in order with one selection and undo entry', async () => {
    const editor = createEditor()

    await editor.placeFiles([svgFile(), svgFile('symbol.svg', 20, 10)], 200, 100)

    const roots = editor.graph.getChildren(editor.state.currentPageId)
    expect(roots.map((node) => node.name)).toEqual(['mark', 'symbol'])
    expect(roots.map((node) => node.x)).toEqual([160, 220])
    expect([...editor.state.selectedIds]).toEqual(roots.map((node) => node.id))
    expect(editor.undo.undoLabel).toBe('Place files')

    editor.undoAction()
    expect(editor.graph.getChildren(editor.state.currentPageId)).toHaveLength(0)
    expect(editor.state.selectedIds.size).toBe(0)

    editor.redoAction()
    expect(editor.graph.getChildren(editor.state.currentPageId)).toHaveLength(2)
    expect(editor.state.selectedIds.size).toBe(2)
  })

  test('reads every file before mutating the graph', async () => {
    const editor = createEditor()
    const unreadable = {
      name: 'broken.svg',
      type: 'image/svg+xml',
      text: () => Promise.reject(new Error('read failed'))
    } as File

    await expect(editor.placeFiles([svgFile(), unreadable], 200, 100)).rejects.toThrow(
      'read failed'
    )
    expect(editor.graph.getChildren(editor.state.currentPageId)).toHaveLength(0)
    expect(editor.undo.canUndo).toBe(false)
  })

  test('accepts an SVG filename when the drag source omits its MIME type', async () => {
    const editor = createEditor()
    const file = new File(
      ['<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="5"/></svg>'],
      'fallback.SVG'
    )

    await editor.placeFiles([file], 50, 50)

    const frame = editor.graph.getChildren(editor.state.currentPageId)[0]
    expect(frame.name).toBe('fallback')
    expect(frame.type).toBe('FRAME')
  })

  test('keeps late artwork on its original page and leaves the new selection alone', async () => {
    const editor = createEditor()
    const original = editor.state.currentPageId
    const other = editor.graph.addPage('Other').id
    const kept = editor.graph.createNode('RECTANGLE', other, { name: 'Already there' })
    const { file, finishRead } = deferredSVG()

    const placement = editor.placeFiles([file], 200, 100)
    await editor.switchPage(other)
    editor.select([kept.id])
    finishRead()

    expect(await placement).toBe(true)
    expect(editor.graph.getChildren(original).map((node) => node.name)).toEqual(['mark'])
    expect(editor.graph.getChildren(other).map((node) => node.id)).toEqual([kept.id])
    expect([...editor.state.selectedIds]).toEqual([kept.id])
    expect(editor.undo.undoLabel).toBe('Place files')

    editor.undoAction()
    expect(editor.graph.getChildren(original)).toHaveLength(0)
    expect([...editor.state.selectedIds]).toEqual([kept.id])

    editor.redoAction()
    expect(editor.graph.getChildren(original).map((node) => node.name)).toEqual(['mark'])
    expect([...editor.state.selectedIds]).toEqual([kept.id])

    await editor.switchPage(original)
    editor.undoAction()
    expect(editor.graph.getChildren(original)).toHaveLength(0)
    expect(editor.state.selectedIds.size).toBe(0)

    editor.redoAction()
    const [artwork] = editor.graph.getChildren(original)
    expect(artwork.name).toBe('mark')
    expect([...editor.state.selectedIds]).toEqual([artwork.id])
  })

  test('replays delayed slide placement without changing another slide selection', async () => {
    const editor = createEditor()
    editor.replaceGraph(createDocumentGraph('slides', 'light'))
    const original = expectDefined(editor.state.focusedSlideId)
    const other = expectDefined(editor.addSlide(original))
    const originalLayer = editor.graph.createNode('RECTANGLE', original, { name: 'On original' })
    const otherLayer = editor.graph.createNode('RECTANGLE', other, { name: 'On other' })
    editor.focusSlide(original)
    editor.select([originalLayer.id])
    editor.undo.clear()
    const { file, finishRead } = deferredSVG()

    const placement = editor.placeFiles([file], 200, 100)
    editor.focusSlide(other)
    editor.select([otherLayer.id])
    finishRead()

    expect(await placement).toBe(true)
    expect(editor.graph.getChildren(original).map((node) => node.name)).toEqual([
      'On original',
      'mark'
    ])
    expect([...editor.state.selectedIds]).toEqual([otherLayer.id])

    editor.undoAction()
    expect(editor.graph.getChildren(original).map((node) => node.name)).toEqual(['On original'])
    expect([...editor.state.selectedIds]).toEqual([otherLayer.id])
    editor.redoAction()
    expect([...editor.state.selectedIds]).toEqual([otherLayer.id])

    editor.focusSlide(original)
    editor.undoAction()
    expect([...editor.state.selectedIds]).toEqual([originalLayer.id])
    editor.redoAction()
    const artwork = expectDefined(
      editor.graph.getChildren(original).find((node) => node.name === 'mark')
    )
    expect([...editor.state.selectedIds]).toEqual([artwork.id])
  })

  test('clears a deleted placed layer from the selection when undo runs in Grid view', async () => {
    const editor = createEditor()
    editor.replaceGraph(createDocumentGraph('slides', 'light'))
    const slide = expectDefined(editor.state.focusedSlideId)

    await editor.placeFiles([svgFile()], 200, 100)
    const artwork = expectDefined(
      editor.graph.getChildren(slide).find((node) => node.name === 'mark')
    )
    editor.focusSlide(null)
    expect([...editor.state.selectedIds]).toEqual([artwork.id])

    editor.undoAction()
    expect(editor.graph.getNode(artwork.id)).toBeUndefined()
    expect([...editor.state.selectedIds]).toEqual([])
  })

  test('reports a deleted destination without moving the artwork to another parent', async () => {
    const editor = createEditor()
    const page = editor.state.currentPageId
    const frame = editor.graph.createNode('FRAME', page, { name: 'Target' })
    editor.select([frame.id])
    const { file, finishRead } = deferredSVG()

    const placement = editor.placeFiles([file], 200, 100)
    editor.graph.deleteNode(frame.id)
    editor.select([])
    finishRead()

    await expect(placement).rejects.toBeInstanceOf(PlacementDestinationError)
    expect(editor.graph.getChildren(page)).toHaveLength(0)
    expect(editor.undo.canUndo).toBe(false)
  })

  test('refuses artwork when the target frame has moved to another slide', async () => {
    const editor = createEditor()
    editor.replaceGraph(createDocumentGraph('slides', 'light'))
    const slide = expectDefined(editor.state.focusedSlideId)
    const other = expectDefined(editor.addSlide(slide))
    const frame = editor.graph.createNode('FRAME', slide)
    editor.focusSlide(slide)
    editor.select([frame.id])
    editor.undo.clear()
    const { file, finishRead } = deferredSVG()

    const placement = editor.placeFiles([file], 200, 100)
    editor.graph.reparentNode(frame.id, other)
    finishRead()

    await expect(placement).rejects.toBeInstanceOf(PlacementDestinationError)
    expect(editor.graph.getChildren(frame.id)).toHaveLength(0)
    expect(editor.undo.canUndo).toBe(false)
  })

  test('still places artwork when its target moves within the same slide', async () => {
    const editor = createEditor()
    editor.replaceGraph(createDocumentGraph('slides', 'light'))
    const slide = expectDefined(editor.state.focusedSlideId)
    const frame = editor.graph.createNode('FRAME', slide)
    const container = editor.graph.createNode('FRAME', slide)
    editor.select([frame.id])
    const { file, finishRead } = deferredSVG()

    const placement = editor.placeFiles([file], 200, 100)
    editor.graph.reparentNode(frame.id, container.id)
    finishRead()

    expect(await placement).toBe(true)
    expect(editor.graph.getChildren(frame.id).map((node) => node.name)).toEqual(['mark'])
  })
})
