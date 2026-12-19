import { describe, expect, test } from 'bun:test'

import type { SessionUpdate, ToolCallUpdate } from '@agentclientprotocol/sdk/unstable'
import { readUIMessageStream, type UIMessage, type UIMessageChunk } from 'ai'

import type { ACPAgentDef } from '@open-pencil/core/constants'
import { appendAll } from '@open-pencil/std/arrays'
import { expectDefined } from '@open-pencil/test-support/assert'

import { createUpdateMapper } from '@/app/ai/agents/acp/events'
import { formatConnectionError } from '@/app/ai/agents/acp/session'
import { agentTurnUsage } from '@/app/ai/agents/acp/usage'
import { classifyToolState } from '@/components/chat/tool/state'

/** The message the chat builds from one turn's updates, as the transport streams them. */
async function transcript(updates: SessionUpdate[]): Promise<UIMessage['parts']> {
  const mapper = createUpdateMapper('turn')
  const chunks: UIMessageChunk[] = [{ type: 'start' }, { type: 'start-step' }]
  for (const update of updates) appendAll(chunks, mapper.map(update))
  appendAll(chunks, [
    ...mapper.end(),
    { type: 'finish-step' },
    { type: 'finish', finishReason: 'stop' }
  ])
  const stream = new ReadableStream<UIMessageChunk>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk)
      controller.close()
    }
  })
  let message: UIMessage | undefined
  for await (const next of readUIMessageStream({ stream })) message = next
  return (message?.parts ?? []).filter((part) => part.type !== 'step-start')
}

function text(value: string, messageId?: string): SessionUpdate {
  return { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: value }, messageId }
}

function thought(value: string): SessionUpdate {
  return { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: value } }
}

function shown(part: UIMessage['parts'][number]) {
  if (!('toolCallId' in part)) return null
  const output = 'output' in part ? part.output : undefined
  return {
    type: part.type,
    input: part.input,
    state: classifyToolState({ toolName: part.type.slice(5), state: part.state, output }),
    output,
    errorText: 'errorText' in part ? part.errorText : undefined
  }
}

/** Codex reports an MCP call titled by server and tool, with them and the arguments as input. */
function codexCall(server: string, tool: string, args: unknown, id = 'call-1'): SessionUpdate {
  return {
    sessionUpdate: 'tool_call',
    toolCallId: id,
    title: `mcp.${server}.${tool}`,
    kind: 'execute',
    status: 'in_progress',
    rawInput: { server, tool, arguments: args }
  }
}

function codexDone(result: unknown, error: unknown = null, id = 'call-1'): SessionUpdate {
  return {
    sessionUpdate: 'tool_call_update',
    toolCallId: id,
    status: error ? 'failed' : 'completed',
    rawOutput: { result, error }
  }
}

/** Cursor first reports a call with neither its tool nor its input; an update names them. */
function cursorStart(title: string, kind: 'other' | 'search'): SessionUpdate {
  return {
    sessionUpdate: 'tool_call',
    toolCallId: 'cur-1',
    title,
    kind,
    status: 'pending',
    rawInput: {}
  }
}

function cursorUpdate(fields: Omit<ToolCallUpdate, 'toolCallId'>): SessionUpdate {
  return { sessionUpdate: 'tool_call_update', toolCallId: 'cur-1', ...fields }
}

const GROK_USE_TOOL = { 'x.ai/tool': { name: 'use_tool', namespace: 'grok_build' } }

/** Grok Build calls every MCP tool through its `use_tool`, naming it `server__tool`. */
function grokCall(id: string, tool: string, args: unknown): SessionUpdate {
  return {
    sessionUpdate: 'tool_call',
    toolCallId: id,
    title: 'use_tool',
    rawInput: { tool_name: tool, tool_input: args },
    _meta: GROK_USE_TOOL
  }
}

function grokDone(id: string, output: { OkayOutput: string } | { Error: string }): SessionUpdate {
  const failed = 'Error' in output
  return {
    sessionUpdate: 'tool_call_update',
    toolCallId: id,
    status: failed ? 'failed' : 'completed',
    rawOutput: { type: 'MCP', output, ...(failed ? { is_error: true } : {}) }
  }
}

/** Antigravity CLI titles an MCP call `Run mcp_<server>_<tool>` and adds a summary to its input. */
function antigravityCall(id: string, name: string, args: Record<string, unknown>): SessionUpdate {
  return {
    sessionUpdate: 'tool_call',
    toolCallId: id,
    title: `Run ${name}`,
    kind: 'other',
    status: 'in_progress',
    rawInput: { ...args, toolSummary: 'Inspect the node' }
  }
}

function mcpText(value: unknown, isError?: boolean) {
  return {
    content: [{ type: 'text', text: JSON.stringify(value) }],
    structuredContent: null,
    ...(isError ? { isError } : {})
  }
}

describe('an ACP turn in the chat', () => {
  test('text forms one part until something else comes between', async () => {
    const parts = await transcript([
      text('I’ll inspect '),
      text('the page.'),
      codexCall('open-pencil', 'get_page_tree', {}),
      codexDone(mcpText({ children: [] })),
      text('Done.')
    ])
    expect(parts.filter((part) => part.type === 'text').map((part) => part.text)).toEqual([
      'I’ll inspect the page.',
      'Done.'
    ])
  })

  test('a new message the agent starts is a new part, though nothing comes between', async () => {
    const parts = await transcript([
      text('Both are running. ', 'msg-1'),
      text('I’ll wait.', 'msg-1'),
      text('The circles are done.', 'msg-2')
    ])
    expect(parts.filter((part) => part.type === 'text').map((part) => part.text)).toEqual([
      'Both are running. I’ll wait.',
      'The circles are done.'
    ])
  })

  test('a run of thoughts shows as one reasoning part', async () => {
    const parts = await transcript([thought('Plan'), thought(' the grid'), text('Building it.')])
    expect(parts.map((part) => part.type)).toEqual(['reasoning', 'text'])
    expect(parts[0]).toMatchObject({ text: 'Plan the grid' })
  })

  test('OpenPencil’s own tools show as the built-in chat’s, with their arguments and result', async () => {
    const [call] = await transcript([
      codexCall('open-pencil', 'render', { jsx: '<Frame name="Calendar" />' }),
      codexDone(mcpText({ id: '1:2', name: 'Calendar' }))
    ])
    expect(shown(expectDefined(call, 'tool part'))).toMatchObject({
      type: 'tool-render',
      input: { jsx: '<Frame name="Calendar" />' },
      state: 'done',
      output: { id: '1:2', name: 'Calendar' }
    })
  })

  test('an exported image is passed on as the built-in chat holds it', async () => {
    const [call] = await transcript([
      codexCall('open-pencil', 'export_image', { ids: ['1:2'] }),
      codexDone({ content: [{ type: 'image', data: 'iVBORw0KGgo=', mimeType: 'image/png' }] })
    ])
    expect(shown(expectDefined(call, 'tool part'))?.output).toEqual({
      base64: 'iVBORw0KGgo=',
      mimeType: 'image/png'
    })
  })

  test('a tool error shows as a failed call with the tool’s message', async () => {
    const parts = await transcript([
      codexCall('open-pencil', 'describe', { id: '9:9' }, 'a'),
      codexDone(mcpText({ error: 'Node 9:9 not found' }, true), null, 'a'),
      codexCall('open-pencil', 'describe', { id: '9:9' }, 'b'),
      codexDone(null, { message: 'tool call timed out' }, 'b')
    ])
    expect(parts.map((part) => shown(part))).toMatchObject([
      { state: 'error', errorText: 'Node 9:9 not found' },
      { state: 'error', errorText: 'tool call timed out' }
    ])
  })

  test('another server’s tools keep the MCP name and result', async () => {
    const result = mcpText({ url: 'https://example.com' })
    const [call] = await transcript([
      codexCall('playwriter', 'execute', { code: 'page.url()' }),
      codexDone(result)
    ])
    expect(shown(expectDefined(call, 'tool part'))).toMatchObject({
      type: 'tool-mcp__playwriter__execute',
      input: { code: 'page.url()' },
      state: 'done',
      output: result
    })
  })

  test('Claude’s calls to OpenPencil’s tools show the same way, input arriving later', async () => {
    const meta = { claudeCode: { toolName: 'mcp__open-pencil__render' } }
    const [call] = await transcript([
      {
        sessionUpdate: 'tool_call',
        toolCallId: 'toolu_1',
        title: 'render',
        kind: 'other',
        status: 'pending',
        rawInput: {},
        _meta: meta
      },
      {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'toolu_1',
        rawInput: { jsx: '<Frame />' },
        _meta: meta
      },
      {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'toolu_1',
        status: 'completed',
        rawOutput: [{ type: 'text', text: JSON.stringify({ id: '1:3' }) }],
        _meta: meta
      }
    ])
    expect(shown(expectDefined(call, 'tool part'))).toMatchObject({
      type: 'tool-render',
      input: { jsx: '<Frame />' },
      state: 'done',
      output: { id: '1:3' }
    })
  })

  test('Cursor’s calls to OpenPencil’s tools show the same way, named by their first update', async () => {
    const [call] = await transcript([
      cursorStart('MCP: tool', 'other'),
      cursorUpdate({
        title: 'open-pencil: get_current_page',
        rawInput: { providerIdentifier: 'open-pencil', toolName: 'get_current_page', args: {} }
      }),
      cursorUpdate({ status: 'in_progress' }),
      cursorUpdate({ status: 'completed', rawOutput: { success: true } })
    ])
    expect(shown(expectDefined(call, 'tool part'))).toMatchObject({
      type: 'tool-get_current_page',
      input: {},
      state: 'done'
    })
  })

  test('Cursor’s own tools take the title of the update that names them', async () => {
    const [call] = await transcript([
      cursorStart('grep', 'search'),
      cursorUpdate({ title: 'grep "Frame"', rawInput: { pattern: 'Frame' } }),
      cursorUpdate({ status: 'completed', rawOutput: {} })
    ])
    expect(expectDefined(call, 'tool part')).toMatchObject({
      type: 'tool-grep "Frame"',
      title: 'grep "Frame"',
      input: { pattern: 'Frame' },
      state: 'output-available'
    })
  })

  test('Grok Build’s calls to OpenPencil’s tools show the same way, with their result or error', async () => {
    const [done, failed] = await transcript([
      grokCall('grok-1', 'open-pencil__get_node', { id: '1:2' }),
      grokDone('grok-1', { OkayOutput: JSON.stringify({ id: '1:2', name: 'Card' }) }),
      grokCall('grok-2', 'open-pencil__describe', { id: '9:9' }),
      grokDone('grok-2', { Error: JSON.stringify({ error: 'Node 9:9 not found' }) })
    ])
    expect(shown(expectDefined(done, 'tool part'))).toMatchObject({
      type: 'tool-get_node',
      input: { id: '1:2' },
      state: 'done',
      output: { id: '1:2', name: 'Card' }
    })
    expect(shown(expectDefined(failed, 'tool part'))).toMatchObject({
      type: 'tool-describe',
      state: 'error',
      errorText: 'Node 9:9 not found'
    })
  })

  test('Grok Build’s calls to another server keep the MCP name', async () => {
    const [call] = await transcript([
      grokCall('grok-1', 'github__create_issue', { title: 'Bug' }),
      grokDone('grok-1', { OkayOutput: 'created' })
    ])
    expect(shown(expectDefined(call, 'tool part'))).toMatchObject({
      type: 'tool-mcp__github__create_issue',
      input: { title: 'Bug' },
      state: 'done'
    })
  })

  test('Antigravity CLI’s calls to OpenPencil’s tools show by name, without its summary', async () => {
    const [own, other] = await transcript([
      antigravityCall('agy-1', 'mcp_open-pencil_get_node', { id: '1:2' }),
      { sessionUpdate: 'tool_call_update', toolCallId: 'agy-1', status: 'completed' },
      antigravityCall('agy-2', 'mcp_github_create_issue', { title: 'Bug' })
    ])
    const call = shown(expectDefined(own, 'tool part'))
    expect(call?.type).toBe('tool-get_node')
    expect(call?.input).toEqual({ id: '1:2' })
    expect(shown(expectDefined(other, 'tool part'))).toMatchObject({
      type: 'tool-Run mcp_github_create_issue'
    })
  })

  test('Antigravity CLI’s calls through call_mcp_tool show as the tool they ran', async () => {
    const [call] = await transcript([
      antigravityCall('agy-1', 'mcp_open-pencil_call_mcp_tool', {
        toolName: 'create_shape',
        arguments: { type: 'FRAME', width: 200, height: 100 }
      })
    ])
    expect(shown(expectDefined(call, 'tool part'))).toMatchObject({
      type: 'tool-create_shape',
      input: { type: 'FRAME', width: 200, height: 100 }
    })
  })

  test('an agent’s own tools keep its title and output', async () => {
    const [call] = await transcript([
      {
        sessionUpdate: 'tool_call',
        toolCallId: 'sh-1',
        title: 'Run ls',
        kind: 'execute',
        status: 'in_progress',
        rawInput: { command: 'ls' }
      },
      {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'sh-1',
        status: 'failed',
        content: [{ type: 'content', content: { type: 'text', text: 'Permission denied' } }]
      }
    ])
    expect(shown(expectDefined(call, 'tool part'))).toMatchObject({
      type: 'tool-Run ls',
      state: 'error',
      errorText: 'Permission denied'
    })
  })

  test('an agent’s own tools keep what they do and the files they name', async () => {
    const parts = await transcript([
      {
        sessionUpdate: 'tool_call',
        toolCallId: 'read-1',
        title: "Read file '/Users/example/skills/SKILL.md'",
        kind: 'read',
        status: 'completed',
        locations: [{ path: '/Users/example/skills/SKILL.md' }],
        rawInput: { command: 'cat SKILL.md' }
      },
      {
        sessionUpdate: 'tool_call',
        toolCallId: 'cp-1',
        title: 'cp /Users/example/a.png /Users/example/b.png',
        kind: 'execute',
        status: 'in_progress',
        rawInput: { command: 'cp a.png b.png' }
      },
      // Claude's adapter names the files a call reads only once its input has streamed in.
      {
        sessionUpdate: 'tool_call',
        toolCallId: 'claude-read',
        title: 'Read',
        kind: 'read',
        status: 'pending'
      },
      {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'claude-read',
        locations: [{ path: '/home/example/notes.md' }],
        rawInput: { file_path: '/home/example/notes.md' }
      }
    ])
    expect(parts.map((part) => ('toolMetadata' in part ? part.toolMetadata : undefined))).toEqual([
      { agentStep: { action: 'read', paths: ['/Users/example/skills/SKILL.md'] } },
      { agentStep: { action: 'command' } },
      { agentStep: { action: 'read', paths: ['/home/example/notes.md'] } }
    ])
  })

  test('a step an update names without input keeps the input the call had', async () => {
    const [call] = await transcript([
      {
        sessionUpdate: 'tool_call',
        toolCallId: 'read-2',
        title: 'Read',
        kind: 'read',
        status: 'in_progress',
        rawInput: { file_path: 'notes.md' }
      },
      {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'read-2',
        locations: [{ path: '/home/example/notes.md' }]
      }
    ])
    expect(expectDefined(call, 'tool part')).toMatchObject({
      toolMetadata: { agentStep: { action: 'read', paths: ['/home/example/notes.md'] } },
      input: { file_path: 'notes.md' }
    })
  })

  test('an image an agent reports shows as one, its data kept once and its text kept', async () => {
    const png: NonNullable<ToolCallUpdate['content']>[number] = {
      type: 'content',
      content: { type: 'image', data: 'iVBORw0K', mimeType: 'image/png' }
    }
    const [generated, viewed] = await transcript([
      {
        sessionUpdate: 'tool_call',
        toolCallId: 'image-1',
        title: 'Image generation',
        kind: 'other',
        status: 'in_progress',
        rawInput: { id: 'image-1' }
      },
      {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'image-1',
        status: 'completed',
        content: [png],
        rawOutput: { revisedPrompt: 'Rain', result: 'iVBORw0K' }
      },
      {
        sessionUpdate: 'tool_call',
        toolCallId: 'view-1',
        title: 'View Image cover.png',
        kind: 'read',
        status: 'completed',
        content: [{ type: 'content', content: { type: 'text', text: 'A cover' } }, png]
      }
    ])
    const image = { base64: 'iVBORw0K', mimeType: 'image/png' }
    expect(expectDefined(generated, 'generation')).toMatchObject({
      toolMetadata: { agentStep: { action: 'image' } },
      output: { revisedPrompt: 'Rain', ...image }
    })
    expect(generated && 'output' in generated ? generated.output : null).not.toHaveProperty(
      'result'
    )
    expect(expectDefined(viewed, 'view')).toMatchObject({ output: { text: 'A cover', ...image } })
  })

  test('a tool_call that arrives already failed ends with its error', async () => {
    const [call] = await transcript([
      {
        sessionUpdate: 'tool_call',
        toolCallId: 'mcp_startup.open-pencil',
        title: 'mcp__open-pencil__startup',
        kind: 'other',
        status: 'failed',
        content: [{ type: 'content', content: { type: 'text', text: 'failed to start' } }]
      }
    ])
    expect(shown(expectDefined(call, 'tool part'))).toMatchObject({
      state: 'error',
      errorText: 'failed to start'
    })
  })

  test('non-text content and other updates add nothing', async () => {
    const parts = await transcript([
      {
        sessionUpdate: 'agent_message_chunk',
        content: {
          type: 'image',
          mimeType: 'image/png',
          data: '',
          uri: 'https://example.com/a.png'
        }
      },
      { sessionUpdate: 'available_commands_update', availableCommands: [] },
      text('')
    ])
    expect(parts).toEqual([])
  })
})

describe('an agent turn’s usage', () => {
  test('counts cached tokens as input, as the AI SDK does, and keeps them apart', () => {
    // As Codex and Claude Code report a short turn: fresh input apart from the cache.
    expect(
      agentTurnUsage(
        {
          inputTokens: 13808,
          cachedReadTokens: 12288,
          cachedWriteTokens: 0,
          outputTokens: 6,
          totalTokens: 26102
        },
        'gpt-6.1-sol[low]'
      )
    ).toEqual({
      model: 'gpt-6.1-sol[low]',
      inputTokens: 26096,
      outputTokens: 6,
      cacheReadTokens: 12288,
      cacheWriteTokens: 0
    })
    expect(
      agentTurnUsage(
        {
          inputTokens: 2,
          cachedReadTokens: 12211,
          cachedWriteTokens: 28866,
          outputTokens: 6,
          totalTokens: 41085
        },
        null
      )
    ).toMatchObject({ model: null, inputTokens: 41079, cacheWriteTokens: 28866 })
  })

  test('leaves cache values unreported when the agent sends none', () => {
    expect(agentTurnUsage({ inputTokens: 10, outputTokens: 2, totalTokens: 12 }, null)).toEqual({
      model: null,
      inputTokens: 10,
      outputTokens: 2,
      cacheReadTokens: null,
      cacheWriteTokens: null
    })
  })
})

describe('formatConnectionError', () => {
  const claudeAgent: ACPAgentDef = {
    id: 'claude-code',
    name: 'Claude Code',
    command: 'claude-agent-acp',
    args: [],
    installCommand: 'npm i -g @agentclientprotocol/claude-agent-acp'
  }

  test('ECONNREFUSED maps to MCP not running', () => {
    const msg = formatConnectionError(new Error('connect ECONNREFUSED 127.0.0.1:7600'))
    expect(msg).toBe('MCP server is not running. Make sure the editor is open.')
  })

  test('fetch failed maps to MCP not running', () => {
    const msg = formatConnectionError(new Error('fetch failed'))
    expect(msg).toBe('MCP server is not running. Make sure the editor is open.')
  })

  test('timeout maps to timeout message', () => {
    const msg = formatConnectionError(new Error('Request timeout after 30s'))
    expect(msg).toBe('MCP server did not respond in time.')
  })

  test('ENOENT maps to install instructions', () => {
    const msg = formatConnectionError(new Error('spawn claude-agent-acp ENOENT'), claudeAgent)
    expect(msg).toBe(
      '"claude-agent-acp" is not installed. Install it with: npm i -g @agentclientprotocol/claude-agent-acp'
    )
  })

  test('other errors pass through', () => {
    const msg = formatConnectionError(new Error('Something unexpected'))
    expect(msg).toBe('Something unexpected')
  })

  test('decoded ACP errors keep the agent message', () => {
    const error = { code: -32600, message: 'Session in use' }
    expect(formatConnectionError(error)).toBe(error.message)
  })

  test('non-Error values converted to string', () => {
    const msg = formatConnectionError('raw string error')
    expect(msg).toBe('raw string error')
  })
})
