import type { ACPAgentID } from '@open-pencil/core/constants'

import type { AgentChoiceCategory } from './options'

/**
 * What an agent's mode lets it do, which the composer shows by its icon: ask before it changes
 * anything, change files without asking, only plan, only read, or run everything without asking.
 */
export type AgentModeKind = 'asks' | 'edits' | 'plan' | 'reads' | 'never-asks'

/**
 * The modes OpenPencil knows, by each agent's own IDs. A mode left out has no kind, so a mode an
 * agent adds is shown by its name alone, never by a guess from it. The `never-asks` modes are the
 * ones the desktop app asks the person about before an agent enters them (`never_asks` in
 * `desktop/src/host/acp.rs`).
 */
const MODE_KINDS: Partial<
  Record<ACPAgentID, Partial<Record<AgentChoiceCategory, Record<string, AgentModeKind>>>>
> = {
  'claude-code': {
    mode: {
      default: 'asks',
      acceptEdits: 'edits',
      plan: 'plan',
      auto: 'never-asks',
      bypassPermissions: 'never-asks'
    }
  },
  codex: {
    mode: {
      'read-only': 'reads',
      agent: 'asks',
      'agent-full-access': 'never-asks'
    },
    collaboration_mode: { plan: 'plan' }
  },
  'gemini-cli': {
    mode: {
      default: 'asks',
      autoEdit: 'edits',
      plan: 'plan',
      yolo: 'never-asks'
    }
  },
  opencode: {
    mode: {
      build: 'asks',
      plan: 'plan'
    }
  },
  atomcode: {
    mode: {
      build: 'asks',
      accept_edits: 'edits',
      plan: 'plan',
      bypass: 'never-asks'
    }
  }
}

/** The kind of `agent`'s `value` for `category`, or null for one OpenPencil does not know. */
export function agentModeKind(
  agent: ACPAgentID | null,
  category: AgentChoiceCategory,
  value: string
): AgentModeKind | null {
  return (agent && MODE_KINDS[agent]?.[category]?.[value]) || null
}
