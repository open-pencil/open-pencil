/** What `/health` tells clients the server does, so a client can refuse a server too old for it. */
export const HEALTH_CAPABILITIES = {
  // It reports agent_session_opened, so a chat may wait for its agent.
  agentSessionEvents: true,
  // `/mcp` takes the client token; a server without it predates the token.
  clientTokens: true,
  // It applies its file and session rules to the stdio bridge's sessions too.
  stdioSessionPolicy: true,
  // `OPENPENCIL_MCP_ROOT` may list several folders, separated as in PATH.
  rootList: true
} as const
