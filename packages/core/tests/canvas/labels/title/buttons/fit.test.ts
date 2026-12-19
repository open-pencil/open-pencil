import { describe, expect, test } from 'bun:test'

import { hitTestTitleRows, TITLE_ACTIONS, type TitleAction } from '@open-pencil/core/canvas'
import Matrix from '@open-pencil/scene-graph/matrix'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'

import {
  fitTitleButtons,
  titleButtonRoom,
  titleButtonsOf
} from '#core/canvas/labels/title/buttons/fit'

const PLAYING = { playable: true, state: 'playing' } as const
const STILL = { playable: false, state: null } as const
const ALL = [...TITLE_ACTIONS]

describe('title buttons', () => {
  test('buttons that do not all fit give way to More', () => {
    for (const room of [1, 2, 3, 4, 5]) {
      const shown = fitTitleButtons(ALL, PLAYING, room)
      expect(shown.length).toBeLessThanOrEqual(room)
      expect(shown.at(-1)).toBe('more')
    }
  })

  test('a narrow title keeps Stop beside More', () => {
    expect(fitTitleButtons(ALL, PLAYING, 2)).toEqual(['stop', 'more'])
  })

  test('a hidden More comes back only while buttons do not fit', () => {
    const shown = ['play', 'export', 'chat'] as const
    expect(fitTitleButtons(shown, PLAYING, 5)).not.toContain('more')
    expect(fitTitleButtons(shown, PLAYING, 2)).toContain('more')
  })

  test('a frame with nothing to play has no Play', () => {
    expect(fitTitleButtons(ALL, STILL, 4)).not.toContain('play')
    expect(fitTitleButtons(['play'], STILL, 4)).toEqual([])
  })

  test('buttons fit only where the title keeps room for its marks', () => {
    expect(titleButtonRoom(400, 3)).toBe(3)
    expect(titleButtonRoom(80, 3)).toBe(2)
    expect(titleButtonRoom(20, 3)).toBe(0)
  })
})

describe('buttons shown on hover', () => {
  const node = createDefaultNode(() => 'frame', 'FRAME', { width: 400 })
  const overlays = {
    titleLayout: {
      actions: ['play', 'export', 'more'] satisfies TitleAction[],
      hoverActions: ['export', 'more'] satisfies TitleAction[]
    },
    titlePlay: () => ({ playable: true, state: null })
  }

  test('join on hover to the left, leaving room only for the buttons always there', () => {
    expect(titleButtonsOf(node, 400, overlays, false)).toMatchObject({
      buttons: ['play'],
      reserved: 1
    })
    expect(titleButtonsOf(node, 400, overlays, true)).toMatchObject({
      buttons: ['export', 'more', 'play'],
      reserved: 1
    })
  })
})

describe('buttons shown always and on hover', () => {
  test('share one room, More keeping in reach what does not fit', () => {
    const node = createDefaultNode(() => 'frame', 'FRAME', { width: 92 })
    const overlays = {
      titleLayout: {
        actions: ['export', 'chat', 'play'] satisfies TitleAction[],
        hoverActions: ['export', 'chat'] satisfies TitleAction[]
      },
      titlePlay: () => ({ playable: true, state: 'playing' as const })
    }
    const focused = titleButtonsOf(node, 92, overlays, true)
    const room = titleButtonRoom(92, Infinity)
    expect(focused.buttons.length).toBeLessThanOrEqual(room)
    // Too many for the room: More keeps the rest in reach, and Stop stays.
    expect(focused.buttons).toContain('more')
    expect(focused.buttons).toContain('stop')
  })
})

describe('a narrow title while its frame plays', () => {
  test('keeps More in reach when playing fills the room', () => {
    const node = createDefaultNode(() => 'frame', 'FRAME', { width: 92 })
    const overlays = {
      titleLayout: {
        actions: ['play', 'chat', 'more'] satisfies TitleAction[],
        hoverActions: ['chat', 'more'] satisfies TitleAction[]
      },
      titlePlay: () => ({ playable: true, state: 'playing' as const })
    }
    const { buttons } = titleButtonsOf(node, 92, overlays, true)
    expect(buttons).toContain('more')
    expect(buttons).toContain('stop')
    expect(buttons.length).toBeLessThanOrEqual(titleButtonRoom(92, Infinity))
  })
})

describe('the buttons always shown', () => {
  const layouts: { actions: TitleAction[]; hoverActions: TitleAction[] }[] = [
    { actions: ['play', 'chat', 'more'], hoverActions: ['chat', 'more'] },
    { actions: ['play', 'export', 'chat', 'more'], hoverActions: ['chat'] },
    { actions: ['export', 'chat', 'play'], hoverActions: ['export', 'chat'] }
  ]
  test('stay at the right end in their places as others join on hover, at any width', () => {
    for (const titleLayout of layouts)
      for (const state of [null, 'still', 'playing'] as const)
        for (let width = 20; width <= 220; width += 6) {
          const node = createDefaultNode(() => 'frame', 'FRAME', { width })
          const overlays = { titleLayout, titlePlay: () => ({ playable: true, state }) }
          const idle = titleButtonsOf(node, width, overlays, false)
          const { buttons } = titleButtonsOf(node, width, overlays, true)
          expect(buttons.slice(buttons.length - idle.buttons.length)).toEqual(idle.buttons)
          expect(buttons.length).toBeLessThanOrEqual(titleButtonRoom(width, Infinity))
          expect(new Set(buttons).size).toBe(buttons.length)
          expect(idle.reserved).toBe(idle.buttons.length)
        }
  })
})

describe('a turned title row', () => {
  test('is found by the pointer on the row itself, not in the box around it', () => {
    // A 100 by 20 row turned 45 degrees about its start, at (200, 200) on the canvas element.
    const matrix = Matrix.multiply(Matrix.translated(200, 200), Matrix.rotated(Math.PI / 4))
    const inverse = Matrix.invert(matrix)
    if (!inverse) throw new Error('The row cannot be turned back')
    const local = { x: 0, y: 0, width: 100, height: 20 }
    const row = { nodeId: 'frame', rect: { x: 180, y: 200, width: 90, height: 85 }, local, inverse }
    const along = Matrix.mapPoint(matrix, { x: 50, y: 10 })
    expect(hitTestTitleRows([row], along.x, along.y)?.nodeId).toBe('frame')
    // Inside the box around the turned row, but on what the frame holds below it.
    expect(hitTestTitleRows([row], 190, 270)).toBeNull()
  })
})
