/** The ACP coding agents OpenPencil can run, and how to start each one. */

export type ACPAgentID =
  | 'claude-code'
  | 'codex'
  | 'gemini-cli'
  | 'antigravity'
  | 'cursor'
  | 'grok-build'
  | 'opencode'
  | 'atomcode'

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
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    command: 'opencode',
    args: ['acp'],
    setupURL: 'https://opencode.ai/docs/cli/acp',
    resumesSessions: true
  },
  {
    id: 'atomcode',
    name: 'AtomCode',
    command: 'atomcode',
    args: ['acp'],
    setupURL: 'https://github.com/atomgit-atomcode/atomcode',
    resumesSessions: true
  }
]

/** The ACP agent a provider runs, or undefined for a provider that is not one. */
export function acpAgentFor(providerID: string): ACPAgentDef | undefined {
  return ACP_AGENTS.find((agent) => `acp:${agent.id}` === providerID)
}
