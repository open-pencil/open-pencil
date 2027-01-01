import {
  agentPairingId,
  CLOUD_MCP_PATH,
  CLOUD_PROTOCOL_VERSION,
  cloudMCPResource,
  cloudTokenScopeSchema,
  isAgentPairingToken,
  type AgentToolCall,
  type AgentToolOutcome
} from '#cloud/contract'
import type { CloudAPIEnvironment } from '#cloud/server/api'
import { resourceChallenge } from '#cloud/server/oauth'
import {
  // eslint-disable-next-line @open-pencil/structure/no-mixed-case-acronym-identifiers -- Upstream export spelling.
  createMcpHandler as createMCPHandler,
  McpServer,
  MissingRequiredClientCapabilityError,
  UnsupportedProtocolVersionError,
  type AuthInfo
} from '@modelcontextprotocol/server'
import { Hono, type MiddlewareHandler } from 'hono'
import { cors } from 'hono/cors'
import * as v from 'valibot'

import { createMCPAPI, MCPAPIError, type MCPAPI } from './api'
import type { MCPCaller } from './context'
import { registerDesignTools, registerPairedDesignTools } from './design'
import { registerDocumentTools } from './documents'
import { registerGuides } from './guides'
import { MCP_INSTRUCTIONS, PAIRED_INSTRUCTIONS } from './instructions'
import { registerDocumentWidget } from './widget'

/** Whom a token stands for and what it may do, or null for one the API refuses. */
async function tokenUser(api: MCPAPI) {
  try {
    const { user } = await api.session.session()
    const { userId, credential, scopes, grant } = user
    if ((credential !== 'token' && credential !== 'app') || !scopes) return null
    return { userId, scopes, grant }
  } catch (error) {
    if (error instanceof MCPAPIError && (error.status === 401 || error.status === 403)) return null
    throw error
  }
}

/**
 * Whether the SDK reports a request it refused as malformed, which its client gets as a 4xx: the
 * endpoint works, so it is no server error. The SDK types only two of these; the rest are plain
 * errors whose messages start this way.
 */
function isClientRejection(error: Error): boolean {
  return (
    error instanceof UnsupportedProtocolVersionError ||
    error instanceof MissingRequiredClientCapabilityError ||
    /^(Rejected (inbound|2025-era) request|Unsupported Media Type:)/.test(error.message)
  )
}

const BEARER = /^Bearer\s+(\S+)$/i

export type MCPRouteDependencies = {
  publicURL: string
  /** The server itself, which each tool calls with the request's token. */
  fetchAPI: (request: Request) => Response | Promise<Response>
  /** Whether apps connect through OAuth, so a request without a token learns where to sign in. */
  oauth: boolean
  /**
   * Runs a design tool in the editor tab paired with an agent, where the server pairs tabs; pairing
   * tokens are refused without it.
   */
  callPairedTool?: (pairingId: string, call: AgentToolCall) => Promise<AgentToolOutcome>
  /** Whether the site's brand icons are served here, for apps to show on the connector. */
  icons?: boolean
  /** Signs a ticket that shows an app one document of its grant read-only, for its widget. */
  viewTicket?: (grant: {
    userId: string
    clientId: string
    workspaceId: string
    documentId: string
  }) => Promise<string>
  /** Hears what failed on the server; a request refused as malformed is its client's error. */
  onError?: (error: Error) => void
  /** Counts calls before they run, inside the endpoint's CORS so a browser client reads a refusal. */
  limit?: MiddlewareHandler
}

/**
 * The MCP endpoint (Streamable HTTP, stateless) for apps people connect, such as ChatGPT, Claude,
 * and Grok, and for scripts with a personal access token. It holds no state between requests and
 * no rights of its own: every tool is a request to the document API with the caller's token.
 */
export function createMCPRoutes(dependencies: MCPRouteDependencies) {
  const { publicURL } = dependencies
  /** What a client shows for the server: apps such as Grok put the icon on its connector. */
  const serverInfo = (name: string) => ({
    name,
    version: CLOUD_PROTOCOL_VERSION,
    websiteUrl: publicURL,
    icons:
      dependencies.icons === false
        ? undefined
        : [
            { src: new URL('/brand/app-icon.svg', publicURL).href, mimeType: 'image/svg+xml' },
            {
              src: new URL('/brand/app-icon-1024.png', publicURL).href,
              mimeType: 'image/png',
              sizes: ['1024x1024']
            }
          ]
  })
  const unauthorized = () => {
    const challenge = dependencies.oauth
      ? resourceChallenge(publicURL, undefined, cloudMCPResource(publicURL))
      : null
    return Response.json(
      { error: { code: 'unauthorized' as const } },
      { status: 401, headers: challenge ? { 'WWW-Authenticate': challenge } : {} }
    )
  }
  const handler = createMCPHandler(
    ({ authInfo }) => {
      const server = new McpServer(serverInfo('OpenPencil Cloud'), {
        instructions: MCP_INSTRUCTIONS
      })
      if (!authInfo) return server
      const pairing = v.safeParse(v.string(), authInfo.extra?.pairing)
      const callPaired = dependencies.callPairedTool
      if (pairing.success && callPaired) {
        const paired = new McpServer(serverInfo('OpenPencil'), {
          instructions: PAIRED_INSTRUCTIONS
        })
        registerPairedDesignTools(paired, (call) =>
          callPaired(pairing.output, {
            ...call,
            agent: { session: `pairing:${pairing.output.slice(0, 16)}` }
          })
        )
        registerGuides(paired)
        return paired
      }
      const workspaceId = v.safeParse(v.string(), authInfo.extra?.workspaceId)
      const userId = v.safeParse(v.string(), authInfo.extra?.userId)
      const sign = dependencies.viewTicket
      const viewTicket =
        sign && workspaceId.success && userId.success
          ? (documentId: string) =>
              sign({
                userId: userId.output,
                clientId: authInfo.clientId,
                workspaceId: workspaceId.output,
                documentId
              })
          : undefined
      const caller: MCPCaller = {
        api: createMCPAPI(dependencies.fetchAPI, publicURL, `Bearer ${authInfo.token}`),
        publicURL,
        scopes: v.parse(v.array(cloudTokenScopeSchema), authInfo.scopes),
        workspaceId: workspaceId.success ? workspaceId.output : undefined,
        viewTicket
      }
      registerDocumentTools(server, caller)
      registerDesignTools(server, caller)
      registerGuides(server)
      if (viewTicket) registerDocumentWidget(server, caller, viewTicket)
      return server
    },
    {
      onerror: (error) => {
        if (!isClientRejection(error)) dependencies.onError?.(error)
      }
    }
  )

  return new Hono<CloudAPIEnvironment>()
    .use(
      CLOUD_MCP_PATH,
      // Clients in a browser send the token themselves; no cookie ever reaches the endpoint.
      cors({
        origin: '*',
        allowHeaders: [
          'Authorization',
          'Content-Type',
          'Mcp-Method',
          'Mcp-Name',
          'Mcp-Protocol-Version',
          'Mcp-Session-Id'
        ],
        exposeHeaders: ['WWW-Authenticate', 'Mcp-Session-Id']
      })
    )
    .use(CLOUD_MCP_PATH, dependencies.limit ?? ((_context, next) => next()))
    .all(CLOUD_MCP_PATH, async (context) => {
      const authorization = context.req.header('authorization')
      const token = authorization?.match(BEARER)?.[1]
      if (!authorization || !token) return unauthorized()
      // A pairing token names an editor tab, not an account: it reaches that tab's design alone.
      if (isAgentPairingToken(token)) {
        if (!dependencies.callPairedTool) return unauthorized()
        const pairingInfo: AuthInfo = {
          token,
          clientId: 'agent-pairing',
          scopes: [],
          extra: { pairing: await agentPairingId(token) }
        }
        return handler.fetch(context.req.raw, { authInfo: pairingInfo })
      }
      const user = await tokenUser(createMCPAPI(dependencies.fetchAPI, publicURL, authorization))
      if (!user) return unauthorized()
      const { grant, scopes, userId } = user
      const authInfo: AuthInfo = {
        token,
        clientId: grant?.clientId ?? 'personal-access-token',
        scopes: [...scopes],
        ...(grant ? { extra: { workspaceId: grant.workspaceId, userId } } : {})
      }
      return handler.fetch(context.req.raw, { authInfo })
    })
}
