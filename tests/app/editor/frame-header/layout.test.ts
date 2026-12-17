import { describe, expect, test } from 'bun:test'

import {
  DEFAULT_FRAME_HEADER,
  normalizeFrameHeader,
  placeFrameHeaderButtons,
  placeFrameHeaderEntry,
  setFrameHeaderEntryHidden,
  shownMarks
} from '@/app/editor/frame-header/layout'

const PLAYING = { playable: true, state: 'playing' } as const
const STILL = { playable: false, state: null } as const

describe('frame header layout', () => {
  test('a stored header keeps its order, drops what is unknown, and takes new entries as default', () => {
    const layout = normalizeFrameHeader({
      marks: ['status', 'name', 'status', 'gone'],
      actions: ['more', 'chat', 'play'],
      hidden: ['name', 'gone']
    })
    expect(layout.marks.filter((mark) => mark !== 'size')).toEqual(['status', 'name'])
    expect(layout.marks).toContain('size')
    // More keeps the end; size and export were not stored, so they start hidden.
    expect(layout.actions.at(-1)).toBe('more')
    expect(new Set(layout.hidden)).toEqual(new Set(['name', 'size', 'export']))
    expect(shownMarks(layout)).toEqual(['status'])
  })

  test('nothing stored reads as the default', () => {
    expect(normalizeFrameHeader({ marks: [], actions: [], hidden: [] })).toEqual({
      ...DEFAULT_FRAME_HEADER
    })
  })

  test('moving an action past More leaves More last', () => {
    const moved = placeFrameHeaderEntry(DEFAULT_FRAME_HEADER, 'play', 3)
    expect(moved.actions.slice(-2)).toEqual(['play', 'more'])
    expect(moved.marks).toEqual(DEFAULT_FRAME_HEADER.marks)
  })
})

describe('frame header buttons', () => {
  test('every action is in the header or in More', () => {
    for (const room of [1, 2, 3, 4, 5]) {
      const { shown, menu } = placeFrameHeaderButtons(DEFAULT_FRAME_HEADER, PLAYING, room)
      expect(shown.length).toBeLessThanOrEqual(room)
      expect(shown).toContain('more')
      expect(new Set([...shown, ...menu])).toEqual(
        new Set(['stop', 'motion', 'reset', 'export', 'chat', 'more'])
      )
    }
  })

  test('a narrow frame keeps Stop beside More', () => {
    const { shown } = placeFrameHeaderButtons(DEFAULT_FRAME_HEADER, PLAYING, 2)
    expect(shown).toEqual(['stop', 'more'])
  })

  test('a hidden More comes back only while buttons do not fit', () => {
    const layout = setFrameHeaderEntryHidden(DEFAULT_FRAME_HEADER, 'more', true)
    expect(placeFrameHeaderButtons(layout, PLAYING, 3).shown).not.toContain('more')
    expect(placeFrameHeaderButtons(layout, PLAYING, 2).shown).toContain('more')
  })

  test('a frame with nothing to play offers no Play, in the header or in More', () => {
    const { shown, menu } = placeFrameHeaderButtons(DEFAULT_FRAME_HEADER, STILL, 4)
    expect([...shown, ...menu]).not.toContain('play')
  })
})
