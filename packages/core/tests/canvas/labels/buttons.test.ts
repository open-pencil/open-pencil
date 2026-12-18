import { describe, expect, test } from 'bun:test'

import {
  fitTitleButtons,
  hitTestTitleRows,
  TITLE_ACTIONS,
  type TitleAction
} from '@open-pencil/core/canvas'
import Matrix from '@open-pencil/scene-graph/matrix'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'

import { titleButtonsOf, titleButtonsShown } from '#core/canvas/labels/buttons'

const PLAYING = { playable: true, state: 'playing' } as const
const STILL = { playable: false, state: null } as const
const ALL = [...TITLE_ACTIONS]

describe('title buttons', () => {
  test('every action is on the title or in More', () => {
    for (const room of [1, 2, 3, 4, 5]) {
      const { shown, menu } = fitTitleButtons(ALL, ALL, PLAYING, room)
      expect(shown.length).toBeLessThanOrEqual(room)
      expect(shown).toContain('more')
      expect(new Set([...shown, ...menu])).toEqual(
        new Set(['stop', 'motion', 'reset', 'export', 'chat', 'more'])
      )
    }
  })

  test('a narrow title keeps Stop beside More', () => {
    expect(fitTitleButtons(ALL, ALL, PLAYING, 2).shown).toEqual(['stop', 'more'])
  })

  test('a hidden More comes back only while buttons do not fit', () => {
    const shown = ['play', 'export', 'chat'] as const
    expect(fitTitleButtons(shown, ALL, PLAYING, 5).shown).not.toContain('more')
    expect(fitTitleButtons(shown, ALL, PLAYING, 2).shown).toContain('more')
  })

  test('a frame with nothing to play has no Play, on its title or in More', () => {
    const { shown, menu } = fitTitleButtons(ALL, ALL, STILL, 4)
    expect([...shown, ...menu]).not.toContain('play')
    expect(fitTitleButtons(['play'], ALL, STILL, 4).shown).toEqual([])
  })

  test('buttons fit only where the title keeps room for its marks', () => {
    expect(titleButtonsShown(400, 3)).toBe(3)
    expect(titleButtonsShown(80, 3)).toBe(2)
    expect(titleButtonsShown(20, 3)).toBe(0)
  })
})

describe('buttons shown on hover', () => {
  const node = createDefaultNode(() => 'frame', 'FRAME', { width: 400 })
  const overlays = {
    titleActions: ['play', 'export', 'more'] satisfies TitleAction[],
    titleHoverActions: ['export', 'more'] satisfies TitleAction[],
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
  test('share one room, those always shown keeping their places', () => {
    const node = createDefaultNode(() => 'frame', 'FRAME', { width: 92 })
    const overlays = {
      titleActions: ['export', 'chat', 'play'] satisfies TitleAction[],
      titleHoverActions: ['export', 'chat'] satisfies TitleAction[],
      titlePlay: () => ({ playable: true, state: 'playing' as const })
    }
    const idle = titleButtonsOf(node, 92, overlays, false)
    const focused = titleButtonsOf(node, 92, overlays, true)
    const room = titleButtonsShown(92, Infinity)
    expect(focused.buttons.length).toBeLessThanOrEqual(room)
    expect(focused.buttons.slice(-idle.buttons.length)).toEqual(idle.buttons)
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
