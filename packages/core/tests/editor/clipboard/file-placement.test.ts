import { afterEach, describe, expect, test } from 'bun:test'

import { SLIDE_ANIMATION } from '#core-tests/helpers/lottie'

import { createEditor, type Editor } from '@open-pencil/core'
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
