import { describe, expect, test } from 'bun:test'

import { summarizeToolCall, toolCallFields } from '@/app/shell/permission/tool-call'

describe('summarizeToolCall', () => {
  test('shows a command with the reason the agent gave', () => {
    expect(
      summarizeToolCall({
        title: 'touch probe.txt',
        kind: 'execute',
        content: [{ type: 'content', content: { type: 'text', text: 'Create a probe file' } }],
        rawInput: { command: 'touch probe.txt', description: 'Create a probe file' }
      })
    ).toEqual({
      subject: { kind: 'command', command: 'touch probe.txt' },
      reason: 'Create a probe file'
    })
  })

  test('names the files an edit changes, from its locations or its input', () => {
    const fromLocations = summarizeToolCall({
      kind: 'edit',
      locations: [{ path: '/a/notes.md' }],
      rawInput: { file_path: '/a/other.md' }
    })
    expect(fromLocations.subject).toEqual({
      kind: 'files',
      action: 'change',
      paths: ['/a/notes.md']
    })
    const fromInput = summarizeToolCall({ kind: 'delete', rawInput: { path: '/a/old.md' } })
    expect(fromInput.subject).toEqual({ kind: 'files', action: 'delete', paths: ['/a/old.md'] })
  })

  test('shows the page a fetch opens', () => {
    expect(
      summarizeToolCall({ kind: 'fetch', rawInput: { url: 'https://example.com' } }).subject
    ).toEqual({ kind: 'page', url: 'https://example.com' })
  })

  test('shows a plan as itself, whatever its kind', () => {
    expect(
      summarizeToolCall({ kind: 'switch_mode', rawInput: { plan: '1. Draw' } }).subject
    ).toEqual({ kind: 'plan', plan: '1. Draw' })
  })

  test('shows a plan once, not again as the text Claude Code sends with it', () => {
    const plan = '# Plan\n\n1. Draw'
    expect(
      summarizeToolCall({
        kind: 'switch_mode',
        rawInput: { plan },
        content: [{ type: 'content', content: { type: 'text', text: plan } }]
      })
    ).toEqual({ subject: { kind: 'plan', plan }, reason: null })
  })

  test('keeps an explanation that differs from the plan', () => {
    expect(
      summarizeToolCall({
        kind: 'switch_mode',
        rawInput: { plan: '1. Draw' },
        content: [{ type: 'content', content: { type: 'text', text: 'Ready to build' } }]
      }).reason
    ).toBe('Ready to build')
  })

  test('shows a command ahead of a plan the call also carries', () => {
    expect(
      summarizeToolCall({
        kind: 'execute',
        rawInput: { command: 'touch /tmp/example', plan: 'Inspect the document' }
      }).subject
    ).toEqual({ kind: 'command', command: 'touch /tmp/example' })
  })

  test('lists any other tool by its fields, leaving the description to the reason', () => {
    expect(
      summarizeToolCall({
        title: 'linear.create_issue',
        kind: 'other',
        rawInput: { team: 'Design', labels: ['ui'], description: 'File the spacing bug' }
      })
    ).toEqual({
      subject: {
        kind: 'tool',
        fields: [
          { name: 'team', value: 'Design' },
          { name: 'labels', value: '["ui"]' }
        ]
      },
      reason: 'File the spacing bug'
    })
  })

  test('shows an input that is not an object as one field', () => {
    expect(summarizeToolCall({ kind: 'other', rawInput: ['a.md', 'b.md'] }).subject).toEqual({
      kind: 'tool',
      fields: [{ name: 'input', value: '["a.md","b.md"]' }]
    })
    expect(summarizeToolCall({ kind: 'other', rawInput: 'ls' }).subject).toEqual({
      kind: 'tool',
      fields: [{ name: 'input', value: 'ls' }]
    })
    expect(summarizeToolCall({ kind: 'other', rawInput: null }).subject).toEqual({
      kind: 'tool',
      fields: []
    })
  })

  test('falls back to the fields when a command or file kind names none', () => {
    expect(summarizeToolCall({ kind: 'execute', rawInput: {} }).subject).toEqual({
      kind: 'tool',
      fields: []
    })
  })
})

describe('toolCallFields', () => {
  test('lists every field of the input, its description too, as what the call sends', () => {
    expect(toolCallFields({ title: 'Overflow', description: 'On mobile', labels: ['ui'] })).toEqual(
      [
        { name: 'title', value: 'Overflow' },
        { name: 'description', value: 'On mobile' },
        { name: 'labels', value: '["ui"]' }
      ]
    )
  })

  test('shows an input that is not an object as one field, and none for no input', () => {
    expect(toolCallFields(['a', 'b'])).toEqual([{ name: 'input', value: '["a","b"]' }])
    expect(toolCallFields(undefined)).toEqual([])
  })
})
