import { expect, userEvent, within } from 'storybook/test'

import { ACP_AGENTS, type ACPAgentID } from '@open-pencil/core/constants'

import type { AgentAccount } from '@/app/ai/agents/setup/accounts'
import type { DetectedAgent } from '@/app/ai/agents/setup/discovery'
import type { AgentSetupState, PiSetupState } from '@/app/ai/agents/setup/view'

import preview from '#storybook/preview'

import AISetupConnection from './AISetupConnection.vue'

interface Args {
  providerID:
    | 'openrouter'
    | 'anthropic'
    | 'openai-compatible'
    | 'acp:claude-code'
    | 'acp:codex'
    | 'harness:pi'
  signInStatus: 'idle' | 'waiting' | 'verifying' | 'blocked' | 'cancelled' | 'expired' | 'failed'
  account: { label: string; freeTier: boolean } | null
  agentSetup?: AgentSetupState
  piSetup?: PiSetupState
  hasSavedKey: boolean
  recommended: boolean
}

function detected(id: ACPAgentID, status: DetectedAgent['status']): DetectedAgent {
  const definition = ACP_AGENTS.find((agent) => agent.id === id) ?? ACP_AGENTS[0]
  return { definition, cliPath: null, adapterPath: null, status }
}

function agentSetup(overrides: Partial<AgentSetupState>): AgentSetupState {
  return {
    supported: true,
    checked: true,
    scanning: false,
    detected: null,
    bridge: false,
    bridgeOutdated: false,
    bridgeCommand: 'npm i -g @open-pencil/mcp@0.15.1',
    npm: true,
    installingAgent: false,
    installingBridge: false,
    error: null,
    ...overrides
  }
}

function account(overrides: Partial<AgentAccount>): AgentAccount {
  return {
    checking: false,
    status: { kind: 'none', label: 'Not logged in' },
    adapter: { name: '@agentclientprotocol/claude-agent-acp', version: '0.93.0' },
    canSignIn: true,
    signingIn: false,
    signInURL: null,
    acceptsCode: false,
    tools: null,
    error: null,
    ...overrides
  }
}

function piSetup(overrides: Partial<PiSetupState>): PiSetupState {
  return {
    supported: true,
    checked: true,
    scanning: false,
    companion: false,
    companionOutdated: false,
    companionCommand: 'npm i -g @open-pencil/harness@0.15.1',
    bridge: false,
    bridgeOutdated: false,
    bridgeCommand: 'npm i -g @open-pencil/mcp@0.15.1',
    npm: true,
    installingCompanion: false,
    installingBridge: false,
    defaultModel: null,
    error: null,
    ...overrides
  }
}

const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Settings/AI Setup/Connection',
  args: {
    providerID: 'openrouter',
    signInStatus: 'idle',
    hasSavedKey: false,
    recommended: true,
    account: null
  },
  render: (args) => ({
    components: { AISetupConnection },
    setup: () => ({
      args,
      state: {
        apiKey: args.account ? 'sk-or-story' : '',
        customBaseURL: '',
        customModelID: '',
        test: 'idle',
        reason: null,
        account: args.account
      }
    }),
    template:
      '<div class="w-[30rem] max-w-full"><AISetupConnection v-bind="args" :state="state" /></div>'
  })
})

export const OpenRouterSignIn = meta.story({
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('button', { name: 'Sign in with OpenRouter' })).toBeVisible()
    await expect(canvas.getByLabelText('API Key')).toBeVisible()
  }
})
export const OpenRouterWaiting = meta.story({
  args: { signInStatus: 'waiting' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('status')).toBeVisible()
    await expect(canvas.queryByRole('button', { name: 'Sign in with OpenRouter' })).toBeNull()
  }
})
export const OpenRouterVerifying = meta.story({ args: { signInStatus: 'verifying' } })
export const OpenRouterSignedIn = meta.story({
  args: { account: { label: 'OpenPencil', freeTier: false } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('status')).toHaveTextContent('Signed in to OpenRouter')
    await expect(canvas.queryByLabelText('API Key')).toBeNull()
    await expect(canvas.queryByRole('button', { name: 'Test connection' })).toBeNull()
  }
})
export const OpenRouterSignedInWithoutCredits = meta.story({
  args: { account: { label: 'OpenPencil', freeTier: true } }
})
export const OpenRouterPopupBlocked = meta.story({ args: { signInStatus: 'blocked' } })
export const OpenRouterFailed = meta.story({ args: { signInStatus: 'failed' } })
export const OpenRouterExpired = meta.story({ args: { signInStatus: 'expired' } })
export const SavedAPIKey = meta.story({
  args: { providerID: 'anthropic', hasSavedKey: true, recommended: false }
})
export const LocalServer = meta.story({
  args: { providerID: 'openai-compatible', recommended: false }
})
export const CodingAgentInBrowser = meta.story({
  args: {
    providerID: 'acp:claude-code',
    recommended: false,
    agentSetup: agentSetup({ supported: false })
  }
})
export const CodingAgentChecking = meta.story({
  args: {
    providerID: 'acp:codex',
    recommended: false,
    agentSetup: agentSetup({ scanning: true, checked: false })
  }
})
export const CodingAgentInstalled = meta.story({
  args: {
    providerID: 'acp:claude-code',
    recommended: false,
    agentSetup: agentSetup({ detected: detected('claude-code', 'available'), bridge: true })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByRole('button', { name: 'Install adapter' })).toBeNull()
    await expect(canvas.queryByText(/npm i -g/)).toBeNull()
    await expect(canvas.getByRole('button', { name: 'Check again' })).toBeVisible()
  }
})
export const CodingAgentNeedsAdapter = meta.story({
  args: {
    providerID: 'acp:codex',
    recommended: false,
    agentSetup: agentSetup({ detected: detected('codex', 'needs-adapter') })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('button', { name: 'Install adapter' })).toBeVisible()
    await expect(canvas.getByText('Installing runs:')).toBeVisible()
    // The command reads as code after the translated label.
    await expect(canvas.getByText('npm i -g @agentclientprotocol/codex-acp').tagName).toBe('CODE')
    await expect(canvas.getByRole('button', { name: 'Install MCP server' })).toBeVisible()
    await expect(canvas.getByRole('link', { name: 'Learn more' })).toHaveAttribute(
      'href',
      'https://openpencil.dev/programmable/coding-agents#codex'
    )
  }
})
export const CodingAgentNeedsNpm = meta.story({
  args: {
    providerID: 'acp:claude-code',
    recommended: false,
    agentSetup: agentSetup({ detected: detected('claude-code', 'needs-adapter'), npm: false })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('npm i -g @agentclientprotocol/claude-agent-acp')).toBeVisible()
    await expect(canvas.queryByRole('button', { name: 'Install adapter' })).toBeNull()
    await expect(canvas.getByText(/npm i -g @open-pencil\/mcp@/)).toBeVisible()
  }
})
export const CodingAgentSignedIn = meta.story({
  args: {
    providerID: 'acp:claude-code',
    recommended: false,
    agentSetup: agentSetup({
      detected: detected('claude-code', 'available'),
      bridge: true,
      account: account({
        status: { kind: 'account', label: 'Claude Max', account: { email: 'ada@example.com' } },
        tools: { connected: true }
      })
    })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(/Claude Max · ada@example\.com/)).toBeVisible()
    await expect(canvas.getByText(/OpenPencil tools · connected/)).toBeVisible()
    await expect(canvas.queryByRole('button', { name: 'Sign in' })).toBeNull()
  }
})
export const CodingAgentToolsUnreachable = meta.story({
  args: {
    providerID: 'acp:codex',
    recommended: false,
    agentSetup: agentSetup({
      detected: detected('codex', 'available'),
      bridge: true,
      account: account({
        status: { kind: 'account', label: 'ChatGPT Pro', account: { email: 'ada@example.com' } },
        adapter: { name: '@agentclientprotocol/codex-acp', version: '2.2.2' },
        tools: {
          connected: false,
          reason:
            '[codex-acp] MCP server `open-pencil` was not started, because the Codex config already defines an MCP server with this name.'
        }
      })
    })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(/OpenPencil tools · not reachable/)).toBeVisible()
    await expect(canvas.getByText(/Codex can’t reach OpenPencil’s tools/)).toBeVisible()
    await expect(canvas.getByText(/running in Settings → MCP/)).toBeVisible()
    // The agent's own English error stays under Details, in monospace.
    await expect(canvas.queryByText(/already defines an MCP server/)).toBeNull()
    await userEvent.click(canvas.getByRole('button', { name: 'Details' }))
    await expect(canvas.getByText(/already defines an MCP server/).tagName).toBe('PRE')
  }
})
export const CodingAgentToolsUnreachableOutdatedMCP = meta.story({
  args: {
    providerID: 'acp:claude-code',
    recommended: false,
    agentSetup: agentSetup({
      detected: detected('claude-code', 'available'),
      bridge: true,
      bridgeOutdated: true,
      account: account({
        status: { kind: 'account', label: 'Claude Max', account: { email: 'ada@example.com' } },
        tools: {
          connected: false,
          reason:
            'OpenPencil desktop v0.18.0 requires @open-pencil/mcp v0.18.x (major.minor compatibility), but the running MCP server is v0.17.0. Run: npm i -g @open-pencil/mcp@0.18.0, then restart the MCP server.'
        }
      })
    })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(/OpenPencil MCP server · update needed/)).toBeVisible()
    // The server's row offers the fix, so the warning points at it instead of repeating the error.
    await expect(
      canvas.getByText('Update OpenPencil’s MCP server, then press Check again.')
    ).toBeVisible()
    await expect(canvas.queryByText(/major\.minor compatibility/)).toBeNull()
    await expect(canvas.queryByRole('button', { name: 'Details' })).toBeNull()
  }
})
export const CodingAgentSignedOut = meta.story({
  args: {
    providerID: 'acp:claude-code',
    recommended: false,
    agentSetup: agentSetup({
      detected: detected('claude-code', 'available'),
      bridge: true,
      account: account({})
    })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(/not signed in/)).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Sign in' })).toBeVisible()
  }
})
export const CodingAgentSigningIn = meta.story({
  args: {
    providerID: 'acp:claude-code',
    recommended: false,
    agentSetup: agentSetup({
      detected: detected('claude-code', 'available'),
      bridge: true,
      account: account({
        signingIn: true,
        signInURL: 'https://claude.com/cai/oauth/authorize',
        acceptsCode: true
      })
    })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Finish signing in in your browser.')).toBeVisible()
    await expect(canvas.getByRole('link', { name: /Open the sign-in page/ })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Submit code' })).toBeDisabled()
    await expect(canvas.getByRole('button', { name: 'Cancel' })).toBeVisible()
  }
})
export const CodingAgentOtherAdapter = meta.story({
  args: {
    providerID: 'acp:codex',
    recommended: false,
    agentSetup: agentSetup({
      detected: { ...detected('codex', 'available'), adapterPath: '/Users/ada/.bun/bin/codex-acp' },
      bridge: true,
      account: account({ status: null, adapter: { name: 'codex-acp', version: '0.10.0' } })
    })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByText(/found \/Users\/ada\/\.bun\/bin\/codex-acp, another adapter/)
    ).toBeVisible()
    await expect(canvas.getByText('npm i -g @agentclientprotocol/codex-acp')).toBeVisible()
    await expect(canvas.queryByText(/Account/)).toBeNull()
  }
})
export const PiNeedsCompanion = meta.story({
  args: {
    providerID: 'harness:pi',
    recommended: false,
    piSetup: piSetup({ defaultModel: 'openai-codex/gpt-5.6' })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('button', { name: 'Install companion' })).toBeVisible()
    await expect(canvas.getByText(/openai-codex\/gpt-5\.6/)).toBeVisible()
    await expect(canvas.queryByLabelText('API Key')).toBeNull()
  }
})
export const PiReady = meta.story({
  args: {
    providerID: 'harness:pi',
    recommended: false,
    piSetup: piSetup({ companion: true, bridge: true, defaultModel: 'openai-codex/gpt-5.6' })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByRole('button', { name: 'Install companion' })).toBeNull()
    await expect(canvas.queryByText(/npm i -g/)).toBeNull()
  }
})
export const PiNeedsNpm = meta.story({
  args: { providerID: 'harness:pi', recommended: false, piSetup: piSetup({ npm: false }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(/npm i -g @open-pencil\/harness@/)).toBeVisible()
  }
})
export const PiOutdatedMCPFromBun = meta.story({
  args: {
    providerID: 'harness:pi',
    recommended: false,
    piSetup: piSetup({
      companion: true,
      bridge: true,
      bridgeOutdated: true,
      bridgeCommand: 'bun add -g @open-pencil/mcp@0.15.1',
      defaultModel: 'openai-codex/gpt-5.6',
      error: 'canvas-install'
    })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(/OpenPencil MCP server · update needed/)).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Update MCP server' })).toBeVisible()
    await expect(canvas.getByText('bun add -g @open-pencil/mcp@0.15.1')).toBeVisible()
  }
})
