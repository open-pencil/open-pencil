import { describe, expect, test } from 'bun:test'

import type { UIMessage } from 'ai'

import { planSpecOf } from '@/app/ai/chat/plan/mode'

type Part = UIMessage['parts'][number]

function reply(parts: Part[], metadata: unknown = { plan: true }): UIMessage {
  return { id: 'reply', role: 'assistant', metadata, parts }
}

function call(name: string, input: unknown, output: unknown): Part {
  return {
    type: `tool-${name}`,
    toolCallId: `${name}-call`,
    state: 'output-available',
    input,
    output
  } as Part
}

describe('planSpecOf', () => {
  test('a Plan mode reply names the spec it created', () => {
    const created = call('create_spec', { markdown: '# Plan' }, { id: '1:2' })
    expect(planSpecOf(reply([{ type: 'text', text: 'Plan below' }, created]))).toBe('1:2')
  })

  test('the spec a later call revised wins over one created before', () => {
    const created = call('create_spec', { markdown: '# Plan' }, { id: '1:2' })
    const edited = call(
      'edit_spec',
      { id: '3:4', old_string: 'a', new_string: 'b' },
      { markdown: 'b' }
    )
    expect(planSpecOf(reply([created, edited]))).toBe('3:4')
  })

  test('a refused revision names no spec', () => {
    const refused = call('set_spec', { id: '3:4', markdown: '#' }, { error: 'No node 3:4' })
    expect(planSpecOf(reply([refused]))).toBeNull()
  })

  test('a spec written outside Plan mode is no plan', () => {
    const created = call('create_spec', { markdown: '# Notes' }, { id: '1:2' })
    expect(planSpecOf(reply([created], {}))).toBeNull()
  })
})
