import { describe, expect, test } from 'bun:test'

import type { SessionChoices } from '@/app/ai/agents/acp/options'
import { leavesPlanMode, proposedPlan } from '@/app/ai/agents/acp/plan'

const choice = (current: string) => ({ configId: 'mode', name: 'Mode', current, values: [] })

describe('proposedPlan', () => {
  test('a call that carries a plan puts it to the person', () => {
    expect(
      proposedPlan({
        sessionUpdate: 'tool_call',
        toolCallId: 'exit-plan',
        title: 'Ready to code?',
        rawInput: { plan: '# Plan\n\n1. Step' }
      })
    ).toEqual({ toolCallId: 'exit-plan', markdown: '# Plan\n\n1. Step' })
  })

  test('other calls and updates carry none', () => {
    expect(
      proposedPlan({ sessionUpdate: 'tool_call', toolCallId: 'read', title: 'Read', rawInput: {} })
    ).toBeNull()
    expect(
      proposedPlan({
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: 'plan' }
      })
    ).toBeNull()
  })
})

describe('leavesPlanMode', () => {
  const planning: SessionChoices = { mode: choice('plan') }

  test("approving Claude Code's plan moves its mode off Plan", () => {
    expect(leavesPlanMode('claude-code', planning, { mode: 'acceptEdits' })).toBe(true)
  })

  test('Codex leaves Plan in its collaboration mode', () => {
    expect(
      leavesPlanMode(
        'codex',
        { collaboration_mode: { ...choice('plan'), configId: 'collaboration_mode' } },
        { collaboration_mode: 'default' }
      )
    ).toBe(true)
  })

  test('moving between other modes, or another option, leaves no plan', () => {
    expect(
      leavesPlanMode('claude-code', { mode: choice('default') }, { mode: 'acceptEdits' })
    ).toBe(false)
    expect(leavesPlanMode('claude-code', planning, { thought_level: 'high' })).toBe(false)
  })
})
