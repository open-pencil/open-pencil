import { describe, expect, test } from 'bun:test'

import { agentModeKind } from '@/app/ai/agents/acp/modes'

describe('agentModeKind', () => {
  test('marks the modes the desktop app asks about as never asking', () => {
    expect(agentModeKind('claude-code', 'mode', 'bypassPermissions')).toBe('never-asks')
    expect(agentModeKind('claude-code', 'mode', 'auto')).toBe('never-asks')
    expect(agentModeKind('codex', 'mode', 'agent-full-access')).toBe('never-asks')
    expect(agentModeKind('gemini-cli', 'mode', 'yolo')).toBe('never-asks')
    expect(agentModeKind('atomcode', 'mode', 'bypass')).toBe('never-asks')
  })

  test('keeps each agent and option apart', () => {
    expect(agentModeKind('claude-code', 'mode', 'plan')).toBe('plan')
    expect(agentModeKind('codex', 'collaboration_mode', 'plan')).toBe('plan')
    expect(agentModeKind('codex', 'mode', 'plan')).toBeNull()
    expect(agentModeKind('codex', 'mode', 'read-only')).toBe('reads')
    expect(agentModeKind('opencode', 'mode', 'build')).toBe('asks')
    expect(agentModeKind('opencode', 'mode', 'plan')).toBe('plan')
    expect(agentModeKind('atomcode', 'mode', 'accept_edits')).toBe('edits')
  })

  test('gives no kind to a mode, agent, or provider it does not know', () => {
    expect(agentModeKind('claude-code', 'mode', 'dontAsk')).toBeNull()
    expect(agentModeKind('cursor', 'mode', 'default')).toBeNull()
    expect(agentModeKind(null, 'mode', 'default')).toBeNull()
  })
})
