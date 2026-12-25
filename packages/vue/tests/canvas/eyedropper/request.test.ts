import { describe, expect, test } from 'bun:test'

import { openTestEditor } from '@open-pencil/test-support/editor'

import {
  cancelEyedropperSample,
  handleEyedropperDown,
  offersEyedropper,
  requestEyedropperSample
} from '#vue/canvas/eyedropper'

describe('requestEyedropperSample', () => {
  test('switches to the eyedropper while it waits', () => {
    const editor = openTestEditor()
    void requestEyedropperSample(editor)
    expect(editor.state.activeTool).toBe('EYEDROPPER')
  })

  test('resolves null when the user leaves the eyedropper', async () => {
    const editor = openTestEditor()
    const sample = requestEyedropperSample(editor)
    editor.setTool('SELECT')
    expect(await sample).toBeNull()
  })

  test('a click without a renderer answers the request with no color and returns to Move', async () => {
    const editor = openTestEditor()
    const sample = requestEyedropperSample(editor)
    handleEyedropperDown(editor, 10, 10, false)
    expect(await sample).toBeNull()
    expect(editor.state.activeTool).toBe('SELECT')
  })

  test('a new request cancels the one still waiting', async () => {
    const editor = openTestEditor()
    const first = requestEyedropperSample(editor)
    void requestEyedropperSample(editor)
    expect(await first).toBeNull()
    expect(editor.state.activeTool).toBe('EYEDROPPER')
  })

  test('cancelling resolves null and brings Move back', async () => {
    const editor = openTestEditor()
    const sample = requestEyedropperSample(editor)
    cancelEyedropperSample(editor)
    expect(await sample).toBeNull()
    expect(editor.state.activeTool).toBe('SELECT')
  })

  test('cancelling without a waiting request leaves the tool alone', () => {
    const editor = openTestEditor()
    editor.setTool('EYEDROPPER')
    cancelEyedropperSample(editor)
    expect(editor.state.activeTool).toBe('EYEDROPPER')
  })

  test('a board does not offer the eyedropper and resolves at once', async () => {
    const editor = openTestEditor()
    editor.setDocumentKind('board')
    expect(offersEyedropper(editor)).toBe(false)
    expect(await requestEyedropperSample(editor)).toBeNull()
    expect(editor.state.activeTool).toBe('SELECT')
  })
})
