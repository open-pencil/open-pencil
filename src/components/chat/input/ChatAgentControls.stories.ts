import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, within } from 'storybook/test'

import type { AgentChoices, AgentModelChoices } from '@/app/ai/agents/acp/options'
import { provideChatChoices } from '@/app/ai/chat/document'
import { createChatChoices } from '@/app/ai/chat/thinking'
import {
  modelSettingsSnapshot,
  replaceAIModelSettings,
  type AIModelProfileId,
  type AIModelSettings
} from '@/app/ai/models'

import ChatAgentAccess from './ChatAgentAccess.vue'
import ChatAgentModelMenu from './ChatAgentModelMenu.vue'
import ChatAgentModeSelect from './ChatAgentModeSelect.vue'

/** The controls' chat, whose choices each story starts from the agent's own. */
const { agentSessionChoices, chatAgentChoices, chooseAgentOptions, ...chatChoices } =
  createChatChoices()

/** What Codex offers: its thinking levels, its sandbox presets as access, and Plan as its mode. */
const CODEX: AgentModelChoices = {
  thought_level: {
    name: 'Reasoning effort',
    current: 'medium',
    values: ['low', 'medium', 'high', 'max', 'ultra'].map((id) => ({
      id,
      name: id[0].toUpperCase() + id.slice(1)
    }))
  },
  mode: {
    name: 'Mode',
    current: 'agent',
    values: [
      { id: 'read-only', name: 'Read-only' },
      { id: 'agent', name: 'Auto review' },
      { id: 'agent-full-access', name: 'Full access' }
    ]
  },
  collaboration_mode: {
    name: 'Collaboration mode',
    current: 'default',
    values: [
      { id: 'default', name: 'Default' },
      { id: 'plan', name: 'Plan', description: 'Plan before making changes' }
    ]
  }
}

/** The values Codex runs on when the chat names none. */
const CODEX_OWN: AgentChoices = {
  thought_level: 'medium',
  mode: 'agent',
  collaboration_mode: 'default'
}

/** What Claude Code offers: its efforts, and its modes, Plan among them. */
const CLAUDE: AgentModelChoices = {
  thought_level: {
    name: 'Effort',
    current: 'default',
    values: ['default', 'low', 'medium', 'high', 'max'].map((id) => ({
      id,
      name: id[0].toUpperCase() + id.slice(1)
    }))
  },
  mode: {
    name: 'Mode',
    current: 'default',
    values: [
      {
        id: 'default',
        name: 'Manual',
        description: 'Always ask before making changes'
      },
      {
        id: 'acceptEdits',
        name: 'Accept edits',
        description: 'Automatically accept all file edits'
      },
      {
        id: 'plan',
        name: 'Plan',
        description: 'Create a plan before making changes'
      },
      {
        id: 'auto',
        name: 'Auto',
        description: 'Claude handles permission decisions'
      },
      {
        id: 'bypassPermissions',
        name: 'Bypass permissions',
        description: 'Accepts all permissions'
      }
    ]
  }
}

const CLAUDE_OWN: AgentChoices = { thought_level: 'default', mode: 'default' }

const AGENTS = {
  codex: { name: 'Codex', offered: CODEX, own: CODEX_OWN },
  'claude-code': { name: 'Claude Code', offered: CLAUDE, own: CLAUDE_OWN }
} as const

type Agent = keyof typeof AGENTS

/** One agent's profile on the Design role, so each story keeps its own composer choices. */
function agentSettings(agent: Agent, profileId: AIModelProfileId, name: string): AIModelSettings {
  return {
    version: 1,
    connections: [
      {
        id: `connection-${agent}`,
        providerID: `acp:${agent}`,
        customBaseURL: '',
        customAPIType: 'completions',
        credentialProfileId: ''
      }
    ],
    models: [
      {
        id: profileId,
        name,
        connectionId: `connection-${agent}`,
        modelID: '',
        customModelID: '',
        maxOutputTokens: 16384,
        thinkingLevel: 'default',
        capabilities: ['tools']
      }
    ],
    assignments: {
      design: profileId,
      review: 'design',
      fast: 'design',
      vision: null
    }
  }
}

interface Args {
  /** Codex unless named. */
  agent?: Agent
  /** The profile's name, which a long one shortens in the row. */
  name?: string
  /** The composer's model area, as narrow and wide chat panels leave it. */
  width: string
  choices: AgentChoices
  profileId: AIModelProfileId
}

const meta = {
  title: 'App/Chat/Agent Controls',
  beforeEach: (context) => {
    const { agent = 'codex', profileId, choices, name } = context.args
    const { offered, own } = AGENTS[agent]
    const previous = modelSettingsSnapshot()
    replaceAIModelSettings(agentSettings(agent, profileId, name ?? AGENTS[agent].name))
    // The session opened on the agent's own values, which a changed choice differs from.
    agentSessionChoices.value = {
      profileId,
      modelID: '',
      choices: offered,
      defaults: own
    }
    // Every option starts from the agent's own, so a choice from an earlier run does not carry over.
    chooseAgentOptions({ ...own, ...choices })
    return () => {
      agentSessionChoices.value = null
      replaceAIModelSettings(previous)
    }
  },
  render: (args) => ({
    components: { ChatAgentAccess, ChatAgentModelMenu, ChatAgentModeSelect },
    setup: () => {
      provideChatChoices({
        ...chatChoices,
        agentSessionChoices,
        chatAgentChoices,
        chooseAgentOptions
      })
      return { args, codex: (args.agent ?? 'codex') === 'codex' }
    },
    template: `
      <div class="rounded-xl bg-input p-2" :style="{ width: args.width }">
        <div data-slot="agent-controls" class="@container flex min-w-0 items-center gap-0.5">
          <ChatAgentModeSelect :category="codex ? 'collaboration_mode' : 'mode'" />
          <ChatAgentAccess v-if="codex" category="mode" />
          <div class="@container/model flex min-w-0 flex-1 justify-end">
            <ChatAgentModelMenu :access="codex ? 'mode' : null" />
          </div>
        </div>
      </div>`
  })
} satisfies Meta<Args>

export default meta
type Story = StoryObj<typeof meta>

const planning: AgentChoices = {
  collaboration_mode: 'plan',
  mode: 'agent-full-access',
  thought_level: 'ultra'
}

/** Codex on its own values, where choosing Plan switches the next message to it. */
export const Extended: Story = {
  args: { width: '22rem', choices: {}, profileId: 'model-codex-extended' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvasElement.querySelector('[data-test-id="chat-agent-access"]')).toBeNull()
    await userEvent.click(canvas.getByRole('combobox', { name: /^Collaboration mode/ }))
    await userEvent.click(within(document.body).getByRole('option', { name: /^Plan/ }))
    await expect(chatAgentChoices.value.collaboration_mode).toBe('plan')
  }
}

/** Plan with full access and the highest effort: access widened past Codex's own shows on the row. */
export const ExtendedPlanning: Story = {
  args: {
    width: '22rem',
    choices: planning,
    profileId: 'model-codex-extended-plan'
  },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('[data-test-id="chat-agent-access"]')).toBeVisible()
  }
}

/** A narrow composer: the model control keeps the thinking level, access its icon. */
export const Compact: Story = {
  args: { width: '11rem', choices: planning, profileId: 'model-codex-compact' }
}

/** A long profile name on the agent's own level in a narrow composer, shortened inside the row. */
export const CompactLongName: Story = {
  args: {
    width: '9rem',
    choices: {},
    profileId: 'model-codex-long',
    name: 'Codex for the design system'
  }
}

/** Claude Code in Manual, its own mode: the mode's name beside its shield. */
export const ClaudeManual: Story = {
  args: {
    agent: 'claude-code',
    width: '22rem',
    choices: {},
    profileId: 'model-claude-manual'
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('combobox', { name: /^Mode/ }))
    await userEvent.click(within(document.body).getByRole('option', { name: /^Plan/ }))
    await expect(chatAgentChoices.value.mode).toBe('plan')
  }
}

/** A mode that never asks shows in the warning colour, not as a focused control. */
export const ClaudeBypass: Story = {
  args: {
    agent: 'claude-code',
    width: '22rem',
    choices: { mode: 'bypassPermissions' },
    profileId: 'model-claude-bypass'
  },
  play: async ({ canvasElement }) => {
    const trigger = within(canvasElement).getByRole('combobox', {
      name: /^Mode/
    })
    await expect(trigger).toHaveAttribute('data-risky', 'true')
  }
}

/** A narrow composer: the mode keeps its icon, and the model its icon. */
export const ClaudeCompact: Story = {
  args: {
    agent: 'claude-code',
    width: '10rem',
    choices: { mode: 'bypassPermissions' },
    profileId: 'model-claude-compact'
  }
}
