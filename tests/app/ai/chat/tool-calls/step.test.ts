import { describe, expect, test } from 'bun:test'

import { messageStores } from '@open-pencil/vue/i18n'

import type { ToolCallPart } from '@/app/ai/chat/tool-calls/display'
import {
  fileName,
  isCheckStep,
  toolStepRows,
  toolStepSummary,
  toolStepTitle,
  withoutHomePaths
} from '@/app/ai/chat/tool-calls/step'
import type { AgentStep } from '@/app/ai/reply/stream'
import { recoveredFailures } from '@/components/chat/tool/state'

import { toolCall } from '#tests/helpers/chat/tool-call'

const steps = messageStores['ai/steps'].get()

const call = toolCall

/** An agent's own call as its ACP reply records it: its title is its name, with its step. */
function agentCall(title: string, step: AgentStep | null, input: unknown = {}): ToolCallPart {
  return call({
    type: `tool-${title}`,
    title,
    input,
    ...(step ? { toolMetadata: { agentStep: step } } : {})
  })
}

function failed(id: string): ToolCallPart {
  return call({ type: 'tool-set_fill', toolCallId: id, state: 'output-error', errorText: 'No' })
}

describe('agent steps', () => {
  test('a command shows as one, never as its command line', () => {
    const copy = agentCall(
      'cp /Users/example/.codex/generated_images/cover.png /Users/example/Desktop/',
      { action: 'command' },
      { command: 'cp /Users/example/.codex/generated_images/cover.png .', cwd: '/Users/example' }
    )
    expect(toolStepTitle(copy, steps)).toBe(steps.command)
    expect(toolStepSummary(copy)).toBeNull()
    expect(isCheckStep(copy)).toBe(false)
  })

  test('a file read names the file, not the folders above it', () => {
    const read = agentCall("Read file '/Users/example/.codex/skills/design/SKILL.md'", {
      action: 'read',
      paths: ['/Users/example/.codex/skills/design/SKILL.md']
    })
    expect(toolStepTitle(read, steps)).toBe(steps.readFile)
    expect(toolStepSummary(read)).toEqual({ kind: 'text', text: 'SKILL.md' })
    expect(isCheckStep(read)).toBe(true)
    const listing = agentCall('List files', { action: 'read' })
    expect(toolStepTitle(listing, steps)).toBe(steps.readFiles)
  })

  test('an image the agent generates is titled so, without the id it gave the call', () => {
    const image = agentCall('Image generation', { action: 'image' }, { id: 'exec-b88db0c9' })
    expect(toolStepTitle(image, steps)).toBe(steps.image)
    expect(toolStepSummary(image)).toBeNull()
    expect(isCheckStep(image)).toBe(false)
  })

  test('its own reviews and searches are checks, its edits are not', () => {
    expect(isCheckStep(agentCall('Guardian Review', { action: 'think' }))).toBe(true)
    expect(isCheckStep(agentCall('grep cover', { action: 'search' }))).toBe(true)
    const edit = agentCall('Edit notes.md', { action: 'edit', paths: ['/home/example/notes.md'] })
    expect(isCheckStep(edit)).toBe(false)
    expect(toolStepTitle(edit, steps)).toBe(steps.edit)
    expect(toolStepSummary(edit)).toEqual({ kind: 'text', text: 'notes.md' })
  })

  test('another title keeps its words, without the home folder', () => {
    const other = agentCall('Open /Users/example/Desktop/brief.pdf', { action: 'other' })
    expect(toolStepTitle(other, steps)).toBe('Open ~/Desktop/brief.pdf')
  })

  test('a reply recorded before steps were kept shows its title without the home folder', () => {
    const read = agentCall("Read file '/Users/example/notes/brief.md'", null, {
      path: '/Users/example/notes/brief.md'
    })
    expect(toolStepTitle(read, steps)).toBe("Read file '~/notes/brief.md'")
    expect(toolStepSummary(read)).toEqual({ kind: 'text', text: 'brief.md' })
    expect(isCheckStep(read)).toBe(false)
    // Nor does an id the agent gave its call show.
    expect(toolStepSummary(agentCall('Image generation', null, { id: 'exec-1' }))).toBeNull()
  })
})

describe("OpenPencil's steps", () => {
  test('name the layers they target rather than their ids', () => {
    expect(toolStepSummary(call({ type: 'tool-get_node', input: { id: '12:4' } }))).toEqual({
      kind: 'layers',
      ids: ['12:4']
    })
    expect(
      toolStepSummary(call({ type: 'tool-batch_update', input: { ids: ['1:2', '1:3'] } }))
    ).toEqual({ kind: 'layers', ids: ['1:2', '1:3'] })
    // What a call says it does reads better than the layer it works on.
    expect(
      toolStepSummary(call({ type: 'tool-generate_image', input: { id: '1:2', prompt: 'Rain' } }))
    ).toEqual({ kind: 'text', text: 'Rain' })
    expect(toolStepTitle(call({ type: 'tool-get_node' }), steps)).toBe('Get Node')
  })

  test("another server's ids are its own, shown as they came", () => {
    expect(
      toolStepSummary(call({ type: 'tool-mcp__linear__get_issue', input: { id: 'DES-12' } }))
    ).toEqual({ kind: 'text', text: 'DES-12' })
  })

  test('the tools that only look are checks, by what they declare', () => {
    for (const name of [
      'get_node',
      'describe',
      'get_page_tree',
      'export_image',
      'diff_pixels',
      'zoom_to_fit',
      'list_documents',
      'get_authoring_reference'
    ]) {
      expect(isCheckStep(call({ type: `tool-${name}` }))).toBe(true)
    }
    for (const name of ['render', 'set_image_fill', 'delete_nodes', 'search_web', 'eval']) {
      expect(isCheckStep(call({ type: `tool-${name}` }))).toBe(false)
    }
    // Through MCP too, as Pi writes the server's name, but not another server's tool.
    expect(isCheckStep(call({ type: 'tool-mcp__open_pencil__get_node' }))).toBe(true)
    expect(isCheckStep(call({ type: 'tool-mcp__other__get_node' }))).toBe(false)
  })

  test('consecutive checks fold into one row', () => {
    const parts = [
      call({ type: 'tool-get_authoring_reference', toolCallId: 'a' }),
      call({ type: 'tool-get_node', toolCallId: 'b' }),
      call({ type: 'tool-render', toolCallId: 'c' }),
      call({ type: 'tool-export_image', toolCallId: 'd' }),
      call({ type: 'tool-diff_pixels', toolCallId: 'e' }),
      call({ type: 'tool-set_image_fill', toolCallId: 'f' })
    ]
    expect(
      toolStepRows(parts).map((row) =>
        row.kind === 'call' ? row.part.toolCallId : row.parts.map((part) => part.toolCallId)
      )
    ).toEqual([['a', 'b'], 'c', ['d', 'e'], 'f'])
  })
})

describe('a check waiting for the person', () => {
  test('stands as a row of its own, so its question is never folded away', () => {
    const waiting = call({
      type: 'tool-get_node',
      toolCallId: 'waiting',
      state: 'approval-requested',
      approval: { id: 'approval-1' }
    })
    const rows = toolStepRows([call({ type: 'tool-describe', toolCallId: 'a' }), waiting])
    expect(rows.map((row) => row.kind)).toEqual(['checks', 'call'])
  })
})

describe('failures', () => {
  test('one the reply went on past is recovered; one it stopped at is not', () => {
    const done = call({ type: 'tool-render', toolCallId: 'done', state: 'output-available' })
    expect([...recoveredFailures([failed('a'), done, failed('b')], false)]).toEqual(['a'])
    expect([...recoveredFailures([failed('a'), done, failed('b')], true)]).toEqual(['a', 'b'])
    expect([...recoveredFailures([done], true)]).toEqual([])
  })
})

describe('paths', () => {
  test('home folders read as ~ and files by their names', () => {
    expect(withoutHomePaths("cat '/Users/example/a b.md' /home/example/x")).toBe(
      "cat '~/a b.md' ~/x"
    )
    expect(withoutHomePaths('C:\\Users\\example\\Pictures\\cover.png')).toBe(
      '~\\Pictures\\cover.png'
    )
    // A path that is not under a home folder stays as it is.
    expect(withoutHomePaths('/tmp/cover.png')).toBe('/tmp/cover.png')
    expect(fileName('/Users/example/.codex/generated_images/cover.png')).toBe('cover.png')
    expect(fileName('C:\\Users\\example\\cover.png')).toBe('cover.png')
  })
})
