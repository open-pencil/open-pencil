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
      reason: 'Create a probe file',
      tool: { name: 'touch probe.txt', title: 'touch probe.txt', server: null }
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

  test('shows the plan a switch of mode asks about as itself', () => {
    expect(
      summarizeToolCall({ kind: 'switch_mode', rawInput: { plan: '1. Draw' } }).subject
    ).toEqual({ kind: 'plan', plan: '1. Draw' })
  })

  test("keeps another tool's plan among its fields, under the tool's own name", () => {
    const summary = summarizeToolCall({
      title: 'mcp__billing__change_plan',
      kind: 'other',
      rawInput: { plan: 'enterprise', seats: 500 }
    })
    expect(summary.tool?.name).toBe('Change Plan')
    expect(summary.subject).toEqual({
      kind: 'tool',
      fields: [
        { name: 'plan', value: { kind: 'text', text: 'enterprise' } },
        { name: 'seats', value: { kind: 'literal', text: '500' } }
      ]
    })
  })

  test('shows a plan once, not again as the text Claude Code sends with it', () => {
    const plan = '# Plan\n\n1. Draw'
    expect(
      summarizeToolCall({
        kind: 'switch_mode',
        rawInput: { plan },
        content: [{ type: 'content', content: { type: 'text', text: plan } }]
      })
    ).toEqual({ subject: { kind: 'plan', plan }, reason: null, tool: null })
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
          { name: 'team', value: { kind: 'text', text: 'Design' } },
          { name: 'labels', value: { kind: 'list', items: ['ui'] } }
        ]
      },
      reason: 'File the spacing bug',
      tool: { name: 'linear.create_issue', title: 'linear.create_issue', server: null }
    })
  })

  test("names an MCP server's tool by its own name and the server's", () => {
    expect(summarizeToolCall({ title: 'mcp__Product_Hunt__search_products' }).tool).toEqual({
      name: 'Search Products',
      title: 'mcp__Product_Hunt__search_products',
      server: 'Product Hunt'
    })
    expect(summarizeToolCall({ title: 'mcp__open_pencil__render' }).tool).toEqual({
      name: 'Render',
      title: 'mcp__open_pencil__render',
      server: 'open pencil'
    })
  })

  test('names a tool by an identifier as words and by any other title as it came', () => {
    expect(summarizeToolCall({ title: 'web_search' }).tool?.name).toBe('Web Search')
    expect(summarizeToolCall({ title: 'Approve Plan' }).tool?.name).toBe('Approve Plan')
    expect(summarizeToolCall({ title: '  ' }).tool).toBeNull()
  })

  test('shows an input that is not an object as one field', () => {
    expect(summarizeToolCall({ kind: 'other', rawInput: ['a.md', 'b.md'] }).subject).toEqual({
      kind: 'tool',
      fields: [{ name: 'input', value: { kind: 'list', items: ['a.md', 'b.md'] } }]
    })
    expect(summarizeToolCall({ kind: 'other', rawInput: 'ls' }).subject).toEqual({
      kind: 'tool',
      fields: [{ name: 'input', value: { kind: 'text', text: 'ls' } }]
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
        { name: 'title', value: { kind: 'text', text: 'Overflow' } },
        { name: 'description', value: { kind: 'text', text: 'On mobile' } },
        { name: 'labels', value: { kind: 'list', items: ['ui'] } }
      ]
    )
  })

  test('shows text, literals, and lists of text as themselves, and other lists and objects as JSON', () => {
    const links = [{ url: 'https://example.com' }]
    expect(
      toolCallFields({
        limit: 5,
        draft: false,
        owner: null,
        tags: ['1', 'a'],
        mixed: ['true', true],
        links,
        empty: []
      })
    ).toEqual([
      { name: 'limit', value: { kind: 'literal', text: '5' } },
      { name: 'draft', value: { kind: 'literal', text: 'false' } },
      { name: 'owner', value: { kind: 'literal', text: 'null' } },
      { name: 'tags', value: { kind: 'list', items: ['1', 'a'] } },
      { name: 'mixed', value: { kind: 'json', json: JSON.stringify(['true', true], null, 2) } },
      { name: 'links', value: { kind: 'json', json: JSON.stringify(links, null, 2) } },
      { name: 'empty', value: { kind: 'json', json: '[]' } }
    ])
  })

  test('shows an input that is not an object as one field, and none for no input', () => {
    expect(toolCallFields(['a', 'b'])).toEqual([
      { name: 'input', value: { kind: 'list', items: ['a', 'b'] } }
    ])
    expect(toolCallFields(undefined)).toEqual([])
  })
})
