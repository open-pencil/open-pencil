/** ACP agents, direct AI providers, and the models each provider recommends. */

export type ACPAgentID =
  | 'claude-code'
  | 'codex'
  | 'gemini-cli'
  | 'antigravity'
  | 'cursor'
  | 'grok-build'

export interface ACPAgentDef {
  id: ACPAgentID
  name: string
  command: string
  args: string[]
  /** The agent's own CLI, when the ACP program is a separate adapter for it. */
  cliCommand?: string
  /** npm package that provides `command` when it is an adapter. */
  adapterPackage?: string
  /** The vendor's installation guide for the agent itself. */
  setupURL?: string
  installCommand?: string
  /** The install command for Windows, run in PowerShell, where `installCommand` needs a POSIX shell. */
  windowsInstallCommand?: string
  /**
   * The ACP auth method setup signs in with, once the agent offers it. `acp` methods run inside
   * the agent through `authenticate`; `terminal` methods run the agent's own login, whose command
   * line the desktop app holds (`desktop/src/host/program.rs`).
   */
  signIn?: { via: 'acp'; method: string } | { via: 'terminal'; method: string }
  /**
   * Whether a saved chat continues the agent's own session through ACP `session/resume`, so the
   * agent keeps what was said. Set only for agents whose adapter is known to resume reliably.
   */
  resumesSessions?: boolean
  /**
   * Whether the agent holds back MCP tools past a total schema size and tells its model to call
   * them through a `call_mcp_tool` tool it does not provide over ACP, as Antigravity CLI does.
   * OpenPencil's MCP server then provides that tool for the agent's sessions.
   */
  defersMCPTools?: boolean
}

export const ACP_AGENTS: ACPAgentDef[] = [
  {
    id: 'claude-code',
    name: 'Claude Code',
    command: 'claude-agent-acp',
    args: [],
    cliCommand: 'claude',
    adapterPackage: '@agentclientprotocol/claude-agent-acp',
    setupURL: 'https://code.claude.com/docs/en/setup',
    installCommand: 'npm i -g @agentclientprotocol/claude-agent-acp',
    signIn: { via: 'terminal', method: 'claude-ai-login' },
    resumesSessions: true
  },
  {
    id: 'codex',
    name: 'Codex',
    command: 'codex-acp',
    args: [],
    cliCommand: 'codex',
    adapterPackage: '@agentclientprotocol/codex-acp',
    setupURL: 'https://developers.openai.com/codex/cli',
    installCommand: 'npm i -g @agentclientprotocol/codex-acp',
    signIn: { via: 'acp', method: 'chat-gpt' },
    resumesSessions: true
  },
  {
    id: 'gemini-cli',
    name: 'Gemini CLI',
    command: 'gemini',
    args: ['--acp'],
    setupURL: 'https://geminicli.com/docs/get-started/installation/',
    installCommand: 'npm i -g @google/gemini-cli'
  },
  {
    id: 'antigravity',
    name: 'Antigravity CLI',
    command: 'agy',
    args: ['acp', '--process-per-session'],
    setupURL: 'https://antigravity.google',
    installCommand: 'curl -fsSL https://antigravity.google/cli/install.sh | bash',
    windowsInstallCommand: 'irm https://antigravity.google/cli/install.ps1 | iex',
    resumesSessions: true,
    defersMCPTools: true
  },
  {
    id: 'cursor',
    name: 'Cursor',
    // Cursor's installer links both `agent` and `cursor-agent`; other CLIs, such as Grok Build,
    // install an `agent` of their own, so only `cursor-agent` is sure to be Cursor.
    command: 'cursor-agent',
    args: ['acp'],
    setupURL: 'https://cursor.com/docs/cli/installation'
  },
  {
    id: 'grok-build',
    name: 'Grok Build',
    command: 'grok',
    args: ['agent', 'stdio'],
    setupURL: 'https://docs.x.ai/build/overview'
  }
]

/** The ACP agent a provider runs, or undefined for a provider that is not one. */
export function acpAgentFor(providerID: string): ACPAgentDef | undefined {
  return ACP_AGENTS.find((agent) => `acp:${agent.id}` === providerID)
}

export type AIProviderID =
  | 'openrouter'
  | 'anthropic'
  | 'openai'
  | 'chatgpt'
  | 'google'
  | 'deepseek'
  | 'openai-compatible'
  | 'zai'
  | 'minimax'
  | 'anthropic-compatible'
  | 'openpencil'
  | 'harness:pi'
  | `acp:${ACPAgentID}`

/** How OpenPencil reaches a provider's models: its API, an ACP coding agent, or the Harness companion. */
export type AIProviderKind = 'api' | 'acp' | 'harness'

/** The kind of a provider, which its ID's prefix names. */
export function providerKind(providerID: string): AIProviderKind {
  if (providerID.startsWith('acp:')) return 'acp'
  return providerID.startsWith('harness:') ? 'harness' : 'api'
}

export const REASONING_EFFORTS = ['minimal', 'low', 'medium', 'high', 'xhigh'] as const
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number]

export interface ModelOption {
  id: string
  name: string
  tag?: string
  capabilities?: readonly ('tools' | 'vision')[]
  recommendedMaxOutputTokens?: number
  /** Tokens a request may hold, prompt and reply together, as the provider's catalog gives it. */
  contextWindow?: number
  releaseDate?: string
  status?: 'active' | 'beta' | 'deprecated'
  /** Lowest reasoning effort the model accepts; lower thinking levels, Off included, use it. */
  minReasoningEffort?: ReasoningEffort
}

/**
 * The model a provider recommends for each of the editor's roles: Design runs the chat, Review
 * critiques designs from screenshots, Fast does quick tasks such as naming conversations, and
 * Vision reads images. Setup assigns them, so nobody has to know which model suits which work.
 */
export interface ProviderRoleModels {
  design: string
  review: string
  fast: string
  /** `null` when no model of the provider reads images. */
  vision: string | null
}

export interface AIProviderDef {
  id: AIProviderID
  name: string
  keyPlaceholder: string
  keyURL: string
  models: ModelOption[]
  defaultModel: string
  /** Absent for a provider whose models the person or the agent chooses. */
  roles?: ProviderRoleModels
  /**
   * Models dropped from `models`, still looked up for profiles saved with them, so they keep
   * what the model accepts, such as its lowest reasoning effort and whether it reads images. An
   * account's own model list may still offer them.
   */
  retiredModels?: ModelOption[]
  supportsCustomBaseURL?: boolean
  supportsCustomModel?: boolean
  /** The credential comes from signing in to an account; there is no key to paste. */
  signInOnly?: boolean
}

const OPENAI_MODELS: ModelOption[] = [
  {
    id: 'gpt-6.2-sol',
    name: 'GPT-6.2 Sol',
    tag: 'Best',
    capabilities: ['tools', 'vision'],
    minReasoningEffort: 'low'
  },
  {
    id: 'gpt-6.3-astra',
    name: 'GPT-6.3 Astra',
    tag: 'Smartest',
    capabilities: ['tools', 'vision'],
    minReasoningEffort: 'low'
  },
  {
    id: 'gpt-6.1-terra',
    name: 'GPT-6.1 Terra',
    tag: 'Balanced',
    capabilities: ['tools', 'vision']
  },
  { id: 'gpt-6-luna', name: 'GPT-6 Luna', tag: 'Fast', capabilities: ['tools', 'vision'] }
]

const RETIRED_OPENAI_MODELS: ModelOption[] = [
  {
    id: 'gpt-6.2-astra',
    name: 'GPT-6.2 Astra',
    capabilities: ['tools', 'vision'],
    minReasoningEffort: 'low'
  },
  {
    id: 'gpt-6.1-sol',
    name: 'GPT-6.1 Sol',
    capabilities: ['tools', 'vision'],
    minReasoningEffort: 'low'
  },
  {
    id: 'gpt-6-astra',
    name: 'GPT-6 Astra',
    capabilities: ['tools', 'vision'],
    minReasoningEffort: 'low'
  }
]

const OPENAI_ROLES: ProviderRoleModels = {
  design: 'gpt-6.2-sol',
  review: 'gpt-6.3-astra',
  fast: 'gpt-6-luna',
  vision: 'gpt-6.2-sol'
}

const CLAUDE_ROLES: ProviderRoleModels = {
  design: 'claude-sonnet-5-5',
  review: 'claude-opus-5-5',
  fast: 'claude-haiku-5-5',
  vision: 'claude-sonnet-5-5'
}

export const HARNESS_PROVIDER_ID = 'harness:pi' as const

export const AI_PROVIDERS: AIProviderDef[] = [
  {
    id: HARNESS_PROVIDER_ID,
    name: 'Pi',
    keyPlaceholder: 'AI Gateway key (optional)',
    keyURL: '',
    defaultModel: '',
    supportsCustomModel: true,
    models: []
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    keyPlaceholder: 'sk-or-…',
    keyURL: 'https://openrouter.ai/keys',
    defaultModel: 'anthropic/claude-sonnet-5.5',
    roles: {
      design: 'anthropic/claude-sonnet-5.5',
      review: 'anthropic/claude-opus-5.5',
      fast: 'anthropic/claude-haiku-5.5',
      vision: 'anthropic/claude-sonnet-5.5'
    },
    supportsCustomModel: true,
    retiredModels: [
      {
        id: 'google/gemini-4-argon',
        name: 'Gemini 4 Argon',
        capabilities: ['tools', 'vision'],
        minReasoningEffort: 'low'
      },
      { id: 'z-ai/glm-5.3', name: 'GLM-5.3', capabilities: ['tools'] },
      { id: 'moonshotai/kimi-k3', name: 'Kimi K3', capabilities: ['tools', 'vision'] },
      {
        id: 'minimax/minimax-m3.1-flash:free',
        name: 'MiniMax-M3.1-Flash',
        capabilities: ['tools', 'vision']
      }
    ],
    models: [
      {
        id: 'anthropic/claude-sonnet-5.5',
        name: 'Claude Sonnet 5.5',
        tag: 'Best for design',
        capabilities: ['tools', 'vision']
      },
      {
        id: 'anthropic/claude-opus-5.5',
        name: 'Claude Opus 5.5',
        tag: 'Deep reasoning',
        capabilities: ['tools', 'vision']
      },
      {
        id: 'anthropic/claude-fable-5.2',
        name: 'Claude Fable 5.2',
        tag: 'Most capable',
        capabilities: ['tools', 'vision']
      },
      {
        id: 'anthropic/claude-haiku-5.5',
        name: 'Claude Haiku 5.5',
        tag: 'Fast',
        capabilities: ['tools', 'vision']
      },
      {
        id: 'openai/gpt-6.2-sol',
        name: 'GPT-6.2 Sol',
        tag: 'Latest OpenAI',
        capabilities: ['tools', 'vision']
      },
      {
        id: 'google/gemini-4-neon',
        name: 'Gemini 4 Neon',
        tag: 'Latest Google',
        capabilities: ['tools', 'vision'],
        minReasoningEffort: 'low'
      },
      {
        id: 'google/gemini-3.8-flash',
        name: 'Gemini 3.8 Flash',
        tag: 'Fast',
        capabilities: ['tools', 'vision']
      },
      {
        id: 'z-ai/glm-5.4',
        name: 'GLM-5.4',
        tag: 'Latest Z.ai',
        capabilities: ['tools', 'vision'],
        minReasoningEffort: 'low'
      },
      {
        id: 'deepseek/deepseek-v4-pro',
        name: 'DeepSeek V4 Pro',
        tag: 'Reasoning',
        capabilities: ['tools']
      },
      {
        id: 'moonshotai/kimi-k3.1-pro',
        name: 'Kimi K3.1 Pro',
        tag: 'Vision + code',
        capabilities: ['tools', 'vision']
      },
      {
        id: 'google/gemma-4-31b-it:free',
        name: 'Gemma 4 31B',
        tag: 'Free',
        capabilities: ['tools', 'vision']
      }
    ]
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    keyPlaceholder: 'sk-ant-…',
    keyURL: 'https://console.anthropic.com/settings/keys',
    defaultModel: 'claude-sonnet-5-5',
    roles: CLAUDE_ROLES,
    models: [
      {
        id: 'claude-sonnet-5-5',
        name: 'Claude Sonnet 5.5',
        tag: 'Best for design',
        capabilities: ['tools', 'vision']
      },
      {
        id: 'claude-opus-5-5',
        name: 'Claude Opus 5.5',
        tag: 'Deep reasoning',
        capabilities: ['tools', 'vision']
      },
      {
        id: 'claude-fable-5-2',
        name: 'Claude Fable 5.2',
        tag: 'Most capable',
        capabilities: ['tools', 'vision']
      },
      {
        id: 'claude-haiku-5-5',
        name: 'Claude Haiku 5.5',
        tag: 'Fast',
        capabilities: ['tools', 'vision']
      }
    ]
  },
  {
    id: 'openai',
    name: 'OpenAI',
    keyPlaceholder: 'sk-…',
    keyURL: 'https://platform.openai.com/api-keys',
    defaultModel: 'gpt-6.2-sol',
    roles: OPENAI_ROLES,
    retiredModels: RETIRED_OPENAI_MODELS,
    models: OPENAI_MODELS
  },
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    keyPlaceholder: '',
    keyURL: '',
    defaultModel: 'gpt-6.2-sol',
    roles: OPENAI_ROLES,
    retiredModels: RETIRED_OPENAI_MODELS,
    signInOnly: true,
    // The Codex backend rejects minimal effort on every model.
    models: OPENAI_MODELS.map((model) => ({ ...model, minReasoningEffort: 'low' }))
  },
  {
    id: 'google',
    name: 'Google AI',
    keyPlaceholder: 'AIza…',
    keyURL: 'https://aistudio.google.com/apikey',
    defaultModel: 'gemini-4-neon',
    retiredModels: [
      {
        id: 'gemini-4-argon',
        name: 'Gemini 4 Argon',
        capabilities: ['tools', 'vision'],
        minReasoningEffort: 'low'
      },
      {
        id: 'gemini-3.1-pro-preview',
        name: 'Gemini 3.1 Pro',
        capabilities: ['tools', 'vision'],
        minReasoningEffort: 'low'
      }
    ],
    roles: {
      design: 'gemini-4-neon',
      review: 'gemini-4-carbon',
      fast: 'gemini-3.8-flash',
      vision: 'gemini-4-neon'
    },
    models: [
      {
        id: 'gemini-4-neon',
        name: 'Gemini 4 Neon',
        tag: 'Best',
        capabilities: ['tools', 'vision'],
        minReasoningEffort: 'low'
      },
      {
        id: 'gemini-4-carbon',
        name: 'Gemini 4 Carbon',
        tag: 'Most capable',
        capabilities: ['tools', 'vision'],
        minReasoningEffort: 'low'
      },
      {
        id: 'gemini-4-hydrogen',
        name: 'Gemini 4 Hydrogen',
        tag: 'Balanced',
        capabilities: ['tools', 'vision'],
        minReasoningEffort: 'low'
      },
      {
        id: 'gemini-3.8-flash',
        name: 'Gemini 3.8 Flash',
        tag: 'Fast',
        capabilities: ['tools', 'vision']
      },
      {
        id: 'gemini-flash-latest',
        name: 'Gemini Flash Latest',
        tag: 'Alias',
        capabilities: ['tools', 'vision']
      }
    ]
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    keyPlaceholder: 'sk-…',
    keyURL: 'https://platform.deepseek.com/api_keys',
    defaultModel: 'deepseek-v4-pro',
    // The Pro model reads no images, so Flash, which does, reviews and reads them.
    roles: {
      design: 'deepseek-v4-pro',
      review: 'deepseek-flash',
      fast: 'deepseek-flash',
      vision: 'deepseek-flash'
    },
    models: [
      { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro', tag: 'Best', capabilities: ['tools'] },
      {
        id: 'deepseek-flash',
        name: 'DeepSeek Flash',
        tag: 'Fast',
        capabilities: ['tools', 'vision']
      }
    ]
  },
  {
    id: 'zai',
    name: 'Z.ai',
    keyPlaceholder: 'API key',
    keyURL: 'https://docs.z.ai/devpack/quick-start',
    defaultModel: 'glm-5.4',
    roles: {
      design: 'glm-5.4',
      review: 'glm-5.4',
      fast: 'glm-5.3-flash',
      vision: 'glm-5.3-flash'
    },
    models: [
      {
        id: 'glm-5.4',
        name: 'GLM-5.4',
        tag: 'Best',
        capabilities: ['tools', 'vision'],
        minReasoningEffort: 'low'
      },
      {
        id: 'glm-5.3',
        name: 'GLM-5.3',
        capabilities: ['tools'],
        minReasoningEffort: 'low'
      },
      {
        id: 'glm-5.3-flash',
        name: 'GLM-5.3-Flash',
        tag: 'Fast',
        capabilities: ['tools', 'vision'],
        minReasoningEffort: 'low'
      },
      {
        id: 'glm-5.3-flashx',
        name: 'GLM-5.3-FlashX',
        capabilities: ['tools', 'vision'],
        minReasoningEffort: 'low'
      },
      {
        id: 'glm-5v-turbo',
        name: 'GLM-5V-Turbo',
        tag: 'Vision',
        capabilities: ['tools', 'vision']
      },
      { id: 'glm-5.2', name: 'GLM-5.2' },
      { id: 'glm-4.7-flash', name: 'GLM-4.7-Flash', tag: 'Free' }
    ]
  },
  {
    id: 'minimax',
    name: 'MiniMax',
    keyPlaceholder: 'API key',
    keyURL: 'https://platform.minimax.io/user-center/basic-information/interface-key',
    defaultModel: 'MiniMax-M3.1-Flash',
    roles: {
      design: 'MiniMax-M3.1-Flash',
      review: 'MiniMax-M3.1-Flash',
      fast: 'MiniMax-M3.1-Flash',
      vision: 'MiniMax-M3.1-Flash'
    },
    models: [
      {
        id: 'MiniMax-M3.1-Flash',
        name: 'MiniMax-M3.1-Flash',
        tag: 'Best',
        capabilities: ['tools', 'vision'],
        minReasoningEffort: 'low'
      },
      {
        id: 'MiniMax-M4',
        name: 'MiniMax-M4',
        contextWindow: 1_000_000,
        capabilities: ['tools', 'vision'],
        minReasoningEffort: 'low'
      },
      { id: 'MiniMax-M3', name: 'MiniMax-M3', capabilities: ['tools', 'vision'] }
    ]
  },
  {
    id: 'openai-compatible',
    name: 'OpenAI-compatible',
    keyPlaceholder: 'API key',
    keyURL: '',
    defaultModel: '',
    models: [],
    supportsCustomBaseURL: true,
    supportsCustomModel: true
  },
  {
    id: 'anthropic-compatible',
    name: 'Anthropic-compatible',
    keyPlaceholder: 'API key',
    keyURL: '',
    defaultModel: '',
    models: [],
    supportsCustomBaseURL: true,
    supportsCustomModel: true
  },
  {
    id: 'openpencil',
    name: 'OpenPencil Cloud',
    keyPlaceholder: '',
    keyURL: '',
    defaultModel: '',
    models: []
  }
]

export const DEFAULT_AI_PROVIDER: AIProviderID = 'openai-compatible'
export const DEFAULT_AI_MODEL =
  AI_PROVIDERS.find((provider) => provider.id === DEFAULT_AI_PROVIDER)?.defaultModel ?? ''
