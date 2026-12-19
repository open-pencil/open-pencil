import { describe, expect, test } from 'bun:test'

import {
  DEFAULT_FRAME_HEADER,
  normalizeFrameHeader,
  placeFrameHeaderEntry,
  setActionVisibility,
  setEntryShown,
  titleLayoutOf
} from '@/app/editor/frame-header/layout'

describe('frame header layout', () => {
  test('a stored header keeps its order, drops what is unknown, and takes new entries as default', () => {
    const layout = normalizeFrameHeader({
      marks: ['status', 'name', 'status', 'gone'],
      hiddenMarks: ['name', 'gone'],
      actions: ['more', 'chat', 'play'],
      visibility: { chat: 'always', play: 'sometimes', gone: 'off' }
    })
    expect(layout.marks.filter((mark) => mark !== 'size')).toEqual(['status', 'name'])
    expect(layout.marks).toContain('size')
    // Size was not stored, so it starts hidden as by default.
    expect(new Set(layout.hiddenMarks)).toEqual(new Set(['name', 'size']))
    // More keeps the end; an unknown visibility reads as the default.
    expect(layout.actions.at(-1)).toBe('more')
    expect(layout.visibility).toEqual({
      play: 'always',
      export: 'off',
      chat: 'always',
      more: 'hover'
    })
    expect(titleLayoutOf(layout)).toEqual({
      marks: ['status'],
      actions: ['chat', 'play', 'more'],
      hoverActions: ['more']
    })
  })

  test('nothing stored reads as the default, which shows the name, the status, and Play', () => {
    const layout = normalizeFrameHeader({ marks: [], hiddenMarks: [], actions: [], visibility: {} })
    expect(layout).toEqual({ ...DEFAULT_FRAME_HEADER })
    expect(titleLayoutOf(layout)).toEqual({
      marks: ['name', 'status'],
      actions: ['play', 'chat', 'more'],
      hoverActions: ['chat', 'more']
    })
  })

  test('a button set to show on hover, always, or never is stored that way', () => {
    let layout = setActionVisibility(DEFAULT_FRAME_HEADER, 'export', 'hover')
    expect(layout.visibility.export).toBe('hover')
    layout = setActionVisibility(layout, 'more', 'off')
    expect(normalizeFrameHeader(layout)).toEqual(layout)
    // Switched back on, a button shows always.
    expect(setEntryShown(layout, 'more', true).visibility.more).toBe('always')
  })

  test('moving an action past More leaves More last', () => {
    const moved = placeFrameHeaderEntry(DEFAULT_FRAME_HEADER, 'play', 3)
    expect(moved.actions.slice(-2)).toEqual(['play', 'more'])
    expect(moved.marks).toEqual(DEFAULT_FRAME_HEADER.marks)
  })
})
