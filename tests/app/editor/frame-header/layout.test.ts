import { describe, expect, test } from 'bun:test'

import {
  DEFAULT_FRAME_HEADER,
  normalizeFrameHeader,
  placeFrameHeaderEntry,
  shownActions,
  shownMarks
} from '@/app/editor/frame-header/layout'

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
    expect(shownActions(layout)).toEqual(['chat', 'play', 'more'])
  })

  test('nothing stored reads as the default, which shows the name, the status, and Play', () => {
    const layout = normalizeFrameHeader({ marks: [], actions: [], hidden: [] })
    expect(layout).toEqual({ ...DEFAULT_FRAME_HEADER })
    expect(shownMarks(layout)).toEqual(['name', 'status'])
    expect(shownActions(layout)).toEqual(['play'])
  })

  test('moving an action past More leaves More last', () => {
    const moved = placeFrameHeaderEntry(DEFAULT_FRAME_HEADER, 'play', 3)
    expect(moved.actions.slice(-2)).toEqual(['play', 'more'])
    expect(moved.marks).toEqual(DEFAULT_FRAME_HEADER.marks)
  })
})
