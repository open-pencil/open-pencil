/** An MCP server that signs in through a separate authorization server, as MCP authorization asks. */
export const OAUTH_MCP_URL = 'https://mcp.example.com/mcp'
export const OAUTH_ISSUER = 'https://auth.example.com'
/** The callback page the tests register, as the browser app would. */
export const OAUTH_REDIRECT_URL = 'https://app.example.com/oauth/mcp.html'

export interface FakeAuthorizationServer {
  fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
  /** The client registrations it received, as their JSON bodies. */
  registrations: unknown[]
  /** The token requests it received, as their form bodies. */
  tokenRequests: URLSearchParams[]
}

/** The server's answer to a request without a token it takes. */
export function oauthRefusal(metadataURL?: string): Response {
  const named = metadataURL ? `, resource_metadata="${metadataURL}", scope="designs:read"` : ''
  return new Response(null, {
    status: 401,
    headers: { 'WWW-Authenticate': `Bearer error="invalid_token"${named}` }
  })
}

/**
 * Protected resource metadata for `OAUTH_MCP_URL`, an authorization server at `OAUTH_ISSUER` with
 * dynamic registration and PKCE, and a token endpoint that numbers the tokens it issues.
 */
export function fakeAuthorizationServer({
  expiresIn = 3600,
  metadataURL
}: {
  expiresIn?: number
  /** Where the metadata is instead, which only the server's refusals tell. */
  metadataURL?: string
} = {}): FakeAuthorizationServer {
  const registrations: unknown[] = []
  const tokenRequests: URLSearchParams[] = []
  let issued = 0

  async function answer(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const at = `${request.method} ${url.origin}${url.pathname}`
    const metadata = { resource: OAUTH_MCP_URL, authorization_servers: [OAUTH_ISSUER] }
    if (metadataURL) {
      if (at === `GET ${metadataURL}`) return Response.json(metadata)
      if (url.origin === new URL(OAUTH_MCP_URL).origin) {
        return url.pathname === new URL(OAUTH_MCP_URL).pathname
          ? oauthRefusal(metadataURL)
          : new Response('Not found', { status: 404 })
      }
    }
    switch (at) {
      case `GET ${new URL(OAUTH_MCP_URL).origin}/.well-known/oauth-protected-resource/mcp`:
        return Response.json(metadata)
      case `GET ${OAUTH_ISSUER}/.well-known/oauth-authorization-server`:
        return Response.json({
          issuer: OAUTH_ISSUER,
          authorization_endpoint: `${OAUTH_ISSUER}/authorize`,
          token_endpoint: `${OAUTH_ISSUER}/token`,
          registration_endpoint: `${OAUTH_ISSUER}/register`,
          response_types_supported: ['code'],
          grant_types_supported: ['authorization_code', 'refresh_token'],
          code_challenge_methods_supported: ['S256'],
          token_endpoint_auth_methods_supported: ['none']
        })
      case `POST ${OAUTH_ISSUER}/register`: {
        const body: unknown = await request.json()
        registrations.push(body)
        return Response.json(
          {
            ...(typeof body === 'object' ? body : {}),
            client_id: `client-${registrations.length}`
          },
          { status: 201 }
        )
      }
      case `POST ${OAUTH_ISSUER}/token`: {
        tokenRequests.push(new URLSearchParams(await request.text()))
        issued++
        return Response.json({
          access_token: `access-${issued}`,
          token_type: 'Bearer',
          expires_in: expiresIn,
          refresh_token: `refresh-${issued}`
        })
      }
      default:
        return new Response('Not found', { status: 404 })
    }
  }

  return {
    fetch: (input, init) => answer(new Request(input, init)),
    registrations,
    tokenRequests
  }
}
