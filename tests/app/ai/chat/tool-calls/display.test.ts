import { describe, expect, test } from 'bun:test'

import { fromUint8Array } from 'js-base64'

import {
  displayedToolOutput,
  groupMessageParts,
  toolErrorText,
  toolHasInput,
  toolImage,
  toolNodeIds,
  toolSource,
  toolDisplayName,
  toolSummary,
  toolPhotoResults,
  toolWebResults,
  type ChatMessagePart,
  type ToolCallPart
} from '@/app/ai/chat/tool-calls/display'
import { classifyToolState, isMCPToolName, toolCallState } from '@/components/chat/tool/state'

function call(part: Partial<ToolCallPart> & { type: `tool-${string}` }): ToolCallPart {
  return {
    toolCallId: part.type,
    state: 'input-available',
    input: {},
    ...part
  } as ToolCallPart
}

describe('tool call display', () => {
  test('summarizes render calls by their root element and name, even while streaming', () => {
    const partial = call({
      type: 'tool-render',
      state: 'input-streaming',
      input: { jsx: '<Frame name="Pricing" w={1200}>\n  <Text>Pl' }
    })
    expect(toolSummary(partial)).toBe('Frame “Pricing”')
    expect(toolSource(partial)).toEqual({
      code: '<Frame name="Pricing" w={1200}>\n  <Text>Pl',
      language: 'design-jsx'
    })
  })

  test('names a render call only by its root element, not by a named child', () => {
    const unnamedRoot = call({
      type: 'tool-render',
      input: { jsx: '<Frame w={320}>\n  <Text name="Price">$9</Text>\n</Frame>' }
    })
    expect(toolSummary(unnamedRoot)).toBe('Frame')
  })

  test('summarizes scripts by their first line and other calls by a naming field', () => {
    expect(toolSummary(call({ type: 'tool-eval', input: { code: 'const a = 1\nreturn a' } }))).toBe(
      'const a = 1'
    )
    expect(toolSummary(call({ type: 'tool-find_nodes', input: { query: 'Button' } }))).toBe(
      'Button'
    )
    expect(toolSummary(call({ type: 'tool-batch_update', input: { ids: ['1:2', '1:3'] } }))).toBe(
      '2 nodes'
    )
    // The prompt says more about a generation than the layer it fills.
    expect(
      toolSummary(
        call({
          type: 'tool-generate_image_with_chatgpt',
          input: { prompt: 'A lighthouse at dusk' }
        })
      )
    ).toBe('A lighthouse at dusk')
    expect(
      toolSummary(
        call({
          type: 'tool-generate_image_with_chatgpt',
          input: { prompt: 'A lighthouse at dusk', id: '1:2' }
        })
      )
    ).toBe('A lighthouse at dusk')
    // Nor does the name the model gives the new layer.
    expect(
      toolSummary(
        call({
          type: 'tool-generate_image_with_chatgpt',
          input: { prompt: 'A lighthouse at dusk', name: 'Hero' }
        })
      )
    ).toBe('A lighthouse at dusk')
  })

  test('collects targeted and produced node ids, but not deleted ones', () => {
    expect(
      toolNodeIds(
        call({
          type: 'tool-render',
          state: 'output-available',
          input: { replace_id: '1:1' },
          output: { id: '2:1', results: [{ id: '2:2' }] }
        })
      )
    ).toEqual(['1:1', '2:1', '2:2'])
    expect(
      toolNodeIds(
        call({
          type: 'tool-delete_nodes',
          state: 'output-available',
          input: { ids: ['1:5'] },
          output: { deleted: ['1:5'] }
        })
      )
    ).toEqual([])
    expect(
      toolNodeIds(
        call({
          type: 'tool-clone_nodes',
          state: 'output-available',
          input: {},
          output: { clones: [{ id: '1:6' }, { id: '1:7' }] }
        })
      )
    ).toEqual(['1:6', '1:7'])
  })

  test('reads errors from failed calls and from error outputs', () => {
    expect(toolErrorText(call({ type: 'tool-x', state: 'output-error', errorText: 'Boom' }))).toBe(
      'Boom'
    )
    expect(
      toolErrorText(
        call({ type: 'tool-x', state: 'output-available', output: { error: 'Not found' } })
      )
    ).toBe('Not found')
  })

  test('shows exported images inline and elides their base64 from the JSON output', () => {
    const base64 = fromUint8Array(new Uint8Array([137, 80, 78, 71]))
    const part = call({
      type: 'tool-export_image',
      state: 'output-available',
      output: { base64, mimeType: 'image/png', width: 10 }
    })
    expect(toolImage(part)).toBe(`data:image/png;base64,${base64}`)
    expect(displayedToolOutput(part)).toEqual({
      base64: `<${base64.length} base64 characters>`,
      mimeType: 'image/png',
      width: 10
    })
    expect(
      toolImage(
        call({
          type: 'tool-export_image',
          state: 'output-available',
          output: { base64, mimeType: 'image/svg+xml' }
        })
      )
    ).toBeNull()
  })

  test('shows the pages a web search found as sources, not its own output', () => {
    const results = [
      {
        url: 'https://example.com/grids',
        title: 'Grids',
        publishedAt: null,
        author: null,
        text: 'Columns and gutters.'
      }
    ]
    const found = call({ type: 'tool-search_web', state: 'output-available', output: { results } })
    expect(toolWebResults(found)).toEqual(results)
    const refused = call({
      type: 'tool-search_web',
      state: 'output-available',
      output: { error: 'Out of credits' }
    })
    expect(toolWebResults(refused)).toBeNull()
    expect(
      toolWebResults(call({ type: 'tool-get_jsx', state: 'output-available', output: { results } }))
    ).toBeNull()
    // An agent such as Claude Code gets it from OpenPencil's MCP server as JSON text.
    const throughMCP = call({
      type: 'tool-mcp__open-pencil__search_web',
      state: 'output-available',
      output: { content: [{ type: 'text', text: JSON.stringify({ results }) }] }
    })
    expect(toolWebResults(throughMCP)).toEqual(results)
  })

  test('reads the photos a stock photo search found and a placement placed, to show and credit', () => {
    const photo = {
      id: 'unsplash:abc',
      description: 'hills at dawn',
      width: 1200,
      height: 800,
      thumbnailURL: 'https://images.unsplash.com/photo-abc?w=400',
      photographer: 'Ann Lee',
      photographerURL: 'https://unsplash.com/@ann?utm_source=openpencil&utm_medium=referral',
      pageURL: 'https://unsplash.com/photos/abc?utm_source=openpencil&utm_medium=referral',
      service: {
        name: 'unsplash',
        label: 'Unsplash',
        siteURL: 'https://unsplash.com/?utm_source=openpencil&utm_medium=referral'
      }
    }
    const searched = {
      searches: [
        { query: 'hills', photos: [photo] },
        { query: 'quokka', photos: [], error: 'No photos for "quokka"' }
      ]
    }
    expect(
      toolPhotoResults(
        call({ type: 'tool-search_stock_photos', state: 'output-available', output: searched })
      )
    ).toEqual([
      { key: '0:0', photo },
      { key: '1', error: 'No photos for "quokka"' }
    ])
    const placed = {
      placed: 1,
      failed: 1,
      results: [
        { id: '0:5', photo },
        { id: '0:6', error: 'Not found' }
      ]
    }
    const rows = [
      { key: '0', layer: '0:5', photo, error: undefined },
      { key: '1', layer: '0:6', photo: undefined, error: 'Not found' }
    ]
    expect(
      toolPhotoResults(
        call({ type: 'tool-place_stock_photos', state: 'output-available', output: placed })
      )
    ).toEqual(rows)
    // An agent such as Claude Code gets it from OpenPencil's MCP server as JSON text.
    const throughMCP = call({
      type: 'tool-mcp__open-pencil__place_stock_photos',
      state: 'output-available',
      output: { content: [{ type: 'text', text: JSON.stringify(placed) }] }
    })
    expect(toolPhotoResults(throughMCP)).toEqual(rows)
    const refused = call({
      type: 'tool-search_stock_photos',
      state: 'output-available',
      output: { error: 'No stock photo service has a key.' }
    })
    expect(toolPhotoResults(refused)).toBeNull()
    expect(
      toolPhotoResults(call({ type: 'tool-get_jsx', state: 'output-available', output: placed }))
    ).toBeNull()
  })

  test('groups consecutive tool calls between other parts', () => {
    const parts: ChatMessagePart[] = [
      { type: 'text', text: 'Plan' },
      call({ type: 'tool-get_selection' }),
      call({ type: 'tool-render' }),
      { type: 'text', text: 'Done' },
      call({ type: 'tool-describe' })
    ]
    expect(
      groupMessageParts(parts).map((group) =>
        group.kind === 'tools' ? group.parts.map(({ index }) => index) : group.index
      )
    ).toEqual([0, [1, 2], 3, [4]])
  })

  test('keeps a run of calls together across the unrendered step boundaries between them', () => {
    const parts: ChatMessagePart[] = [
      call({ type: 'tool-get_selection' }),
      { type: 'step-start' },
      call({ type: 'tool-render' }),
      { type: 'step-start' },
      { type: 'text', text: 'Done' }
    ]
    expect(
      groupMessageParts(parts).map((group) =>
        group.kind === 'tools' ? group.parts.map(({ index }) => index) : group.index
      )
    ).toEqual([[0, 2], 4])
  })

  test('puts each compaction within the reply before the step it kept', () => {
    const parts: ChatMessagePart[] = [
      { type: 'step-start' },
      call({ type: 'tool-render' }),
      { type: 'step-start' },
      call({ type: 'tool-render' }),
      { type: 'step-start' },
      { type: 'text', text: 'Done' }
    ]
    expect(
      groupMessageParts(parts, [1, 2]).map((group) =>
        group.kind === 'compaction' ? `compaction ${group.compaction}` : group.kind
      )
    ).toEqual(['tools', 'compaction 0', 'tools', 'compaction 1', 'part'])
  })
})

describe('toolHasInput', () => {
  test('counts source or any argument as input', () => {
    expect(toolHasInput(call({ type: 'tool-render', input: { jsx: '<Frame />' } }))).toBe(true)
    expect(toolHasInput(call({ type: 'tool-get_node', input: { id: '1:2' } }))).toBe(true)
    expect(toolHasInput(call({ type: 'tool-get_selection', input: {} }))).toBe(false)
    expect(toolHasInput(call({ type: 'tool-get_selection', input: undefined }))).toBe(false)
  })
})

describe('toolDisplayName', () => {
  test('drops the MCP server, however the agent writes its name', () => {
    expect(toolDisplayName(call({ type: 'tool-mcp__open-pencil__get_nodes' }))).toBe('Get Nodes')
    // Pi writes OpenPencil's server as `open_pencil`.
    expect(toolDisplayName(call({ type: 'tool-mcp__open_pencil__get_nodes' }))).toBe('Get Nodes')
  })

  test('shows a title an agent wrote, such as its command, as it came', () => {
    const command = 'python3 -c "print(6*7)"'
    expect(toolDisplayName(call({ type: `tool-${command}` }))).toBe(command)
    expect(toolDisplayName(call({ type: 'tool-Read src/main.ts' }))).toBe('Read src/main.ts')
  })
})

describe('classifyToolState', () => {
  test('recognizes MCP tools by their names', () => {
    expect(isMCPToolName('mcp__server__search')).toBe(true)
    expect(isMCPToolName('get_nodes')).toBe(false)
  })

  test('treats omitted and false MCP isError as success', () => {
    expect(
      classifyToolState({
        toolName: 'mcp__server__search',
        state: 'output-available',
        output: { content: [{ type: 'text', text: 'ok' }] }
      })
    ).toBe('done')
    expect(
      classifyToolState({
        toolName: 'mcp__server__search',
        state: 'output-available',
        output: { content: [], isError: false }
      })
    ).toBe('done')
  })

  test('treats true MCP isError as an error', () => {
    expect(
      classifyToolState({
        toolName: 'mcp__server__search',
        state: 'output-available',
        output: { content: [], isError: true }
      })
    ).toBe('error')
  })

  test('does not classify non-MCP content objects as MCP results', () => {
    expect(
      classifyToolState({
        toolName: 'get_nodes',
        state: 'output-available',
        output: { content: [] }
      })
    ).toBe('done')
  })

  test('preserves generic error precedence', () => {
    expect(
      classifyToolState({
        toolName: 'mcp__server__search',
        state: 'output-available',
        output: { content: [], error: 'failed' }
      })
    ).toBe('error')
    expect(
      classifyToolState({
        toolName: 'mcp__server__search',
        state: 'output-error',
        output: { content: [] }
      })
    ).toBe('error')
  })
})

describe('toolCallState', () => {
  test('classifies a chat part by its tool name, state, and output', () => {
    const part = (fields: Partial<ToolCallPart>) =>
      ({ type: 'tool-apply_patch', toolCallId: 'call', input: {}, ...fields }) as ToolCallPart
    expect(toolCallState(part({ state: 'input-streaming' }))).toBe('pending')
    expect(toolCallState(part({ state: 'output-available', output: { applied: 1 } }))).toBe('done')
    expect(
      toolCallState(part({ state: 'output-available', output: { error: 'Patch does not apply' } }))
    ).toBe('error')
  })
})

describe('approval states', () => {
  test('a call waiting for the person, and one they denied, show as such', () => {
    expect(
      classifyToolState({ toolName: 'mcp__linear__search', state: 'approval-requested' })
    ).toBe('approval')
    expect(classifyToolState({ toolName: 'mcp__linear__search', state: 'output-denied' })).toBe(
      'denied'
    )
  })
})
