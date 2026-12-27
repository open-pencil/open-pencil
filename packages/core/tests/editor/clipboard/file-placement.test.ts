import { afterEach, describe, expect, test } from 'bun:test'

import { SLIDE_ANIMATION } from '#core-tests/helpers/lottie'

import {
  createDocumentGraph,
  createEditor,
  PlacementDestinationError,
  type Editor
} from '@open-pencil/core'
import { readLottie } from '@open-pencil/scene-graph/lottie'
import { expectDefined } from '@open-pencil/test-support/assert'

import { dotLottieArchive } from '#core/io/formats/lottie'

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

describe('dropped Lottie animations', () => {
  const editors: Editor[] = []
  afterEach(() => {
    for (const editor of editors.splice(0)) editor.dispose()
  })
  const lottieEditor = () => {
    const editor = createEditor()
    editors.push(editor)
    return editor
  }

  test('keeps a late Lottie animation on its starting page', async () => {
    const editor = lottieEditor()
    const original = editor.state.currentPageId
    const other = editor.graph.addPage('Other').id
    const kept = editor.graph.createNode('RECTANGLE', other, { name: 'Other layer' })
    const file = new File([JSON.stringify(SLIDE_ANIMATION)], 'late.json')
    const read = Promise.withResolvers<true>()
    const bytes = file.arrayBuffer.bind(file)
    file.arrayBuffer = async () => {
      await read.promise
      return bytes()
    }

    const placement = editor.placeFiles([file], 200, 100)
    await editor.switchPage(other)
    editor.select([kept.id])
    read.resolve(true)

    expect(await placement).toBe(true)
    const [frame] = editor.graph.getChildren(original)
    expect(frame.type).toBe('FRAME')
    expect(editor.graph.getChildren(other).map((node) => node.id)).toEqual([kept.id])
    expect([...editor.state.selectedIds]).toEqual([kept.id])
    editor.undoAction()
    expect(editor.graph.getChildren(original)).toHaveLength(0)
    expect([...editor.state.selectedIds]).toEqual([kept.id])
    editor.redoAction()
    expect(editor.graph.getChildren(original).map((node) => node.id)).toEqual([frame.id])
    expect([...editor.state.selectedIds]).toEqual([kept.id])
  })

  test('a Lottie file becomes a frame of layers that Motion plays, as one undo step', async () => {
    const editor = lottieEditor()
    await editor.placeFiles([new File([JSON.stringify(SLIDE_ANIMATION)], 'slide.json')], 200, 100)
    const [frame] = editor.graph.getChildren(editor.state.currentPageId)
    expect(frame).toMatchObject({ type: 'FRAME', name: 'slide', width: 100, height: 50 })
    expect(frame.timeline).toMatchObject({ duration: 1, loop: true })
    const moving = editor.graph
      .getChildren(frame.id)
      .find((layer) => Object.keys(layer.keyframeTracks).length > 0)
    expect(Object.keys(expectDefined(moving).keyframeTracks)).toContain('motion/translationX')
    expect(editor.undo.undoLabel).toBe('Place files')
    editor.undoAction()
    expect(editor.graph.getChildren(editor.state.currentPageId)).toHaveLength(0)
  })

  test('a .lottie archive imports the animation it holds', async () => {
    const editor = lottieEditor()
    const archive = dotLottieArchive(SLIDE_ANIMATION)
    await editor.placeFiles([new File([archive.slice()], 'slide.lottie')], 200, 100)
    const [frame] = editor.graph.getChildren(editor.state.currentPageId)
    expect(frame).toMatchObject({ type: 'FRAME', width: 100, height: 50 })
    // The frame keeps the archive as it came.
    const lottie = expectDefined(readLottie(frame))
    expect(lottie.format).toBe('lottie')
    expect(editor.graph.images.get(lottie.source)).toEqual(archive)
  })

  test('JSON that is no animation places nothing', async () => {
    const editor = lottieEditor()
    expect(await editor.placeFiles([new File(['{"name":"x"}'], 'data.json')], 0, 0)).toBe(false)
    expect(editor.graph.getChildren(editor.state.currentPageId)).toHaveLength(0)
  })
})
