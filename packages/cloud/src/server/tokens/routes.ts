import { uuidParamSchema, type CloudTokenScope } from '#cloud/contract'
import type { CloudActor, CloudAppGrant } from '#cloud/server/auth'
import type { CloudDatabase } from '#cloud/server/db'
import { ORPCError } from '@orpc/client'
import type { Context } from 'hono'
import { TrieRouter } from 'hono/router/trie-router'
import type { Kysely } from 'kysely'
import * as v from 'valibot'

/**
 * What a route works on, which decides how far an app's grant reaches into it: a workspace, a
 * document, or an upload are checked against the grant's workspace; the account's own lists are
 * closed to apps unless the route narrows them to the grant itself.
 */
export type TokenRouteTarget = 'account' | 'workspace' | 'document' | 'upload'

export type TokenRoute = {
  scope: CloudTokenScope
  target: TokenRouteTarget
  /** For an account route: whether it answers an app with its grant's workspace alone. */
  narrowsToGrant: boolean
}

/** Whether an app's grant reaches the workspace, document, or upload a route names. */
export type GrantReach = (
  target: Exclude<TokenRouteTarget, 'account'>,
  id: string
) => Promise<boolean>

const PARAMETERS: Record<Exclude<TokenRouteTarget, 'account'>, string> = {
  workspace: 'workspaceId',
  document: 'documentId',
  upload: 'uploadId'
}

/** Whether an app's grant reaches the workspace, document, or upload a route names. */
export async function grantReaches(
  database: Kysely<CloudDatabase>,
  { workspaceId, documentId }: CloudAppGrant,
  target: Exclude<TokenRouteTarget, 'account'>,
  id: string
): Promise<boolean> {
  // A view ticket shows its one document, and neither lists nor reaches anything else.
  if (target === 'workspace') return id === workspaceId && !documentId
  if (documentId && target === 'document' && id !== documentId) return false
  const query =
    target === 'document'
      ? database
          .selectFrom('document')
          .select(['document.workspaceId', 'document.id as documentId'])
          .where('document.id', '=', id)
      : database
          .selectFrom('upload')
          .innerJoin('document', 'document.id', 'upload.documentId')
          .select(['document.workspaceId', 'upload.documentId'])
          .where('upload.id', '=', id)
  const row = await query.executeTakeFirst()
  if (documentId && target === 'upload' && row?.documentId !== documentId) return false
  return row?.workspaceId === workspaceId
}

/**
 * The declarations a route takes for `scope`: what it works on, and for an account route whether it
 * answers an app with its grant's workspace alone.
 */
function routesFor(scope: CloudTokenScope) {
  const account: TokenRoute = { scope, target: 'account', narrowsToGrant: false }
  return {
    account,
    /**
     * A route that shares documents or manages people, which personal access tokens reach and
     * apps never do, whatever their grant: an app works on documents, not on who sees them.
     */
    personal: account,
    /** An account route that answers an app with its grant's workspace alone. */
    grant: { scope, target: 'account', narrowsToGrant: true } satisfies TokenRoute,
    workspace: { scope, target: 'workspace', narrowsToGrant: false } satisfies TokenRoute,
    document: { scope, target: 'document', narrowsToGrant: false } satisfies TokenRoute,
    upload: { scope, target: 'upload', narrowsToGrant: false } satisfies TokenRoute
  }
}

/**
 * What tokens a contract route takes: what scope, and what it works on (`contractTokenRoutes`). A
 * route without one takes a signed-in session alone, so a route added later stays closed to tokens
 * until it says otherwise (`requireActiveActor`).
 */
export const tokenRoutes = {
  read: routesFor('documents:read'),
  write: routesFor('documents:write')
}

/** A contract route's token declaration, by its HTTP method and path. */
export type ContractTokenRoute = { method: string; path: `/${string}`; route: TokenRoute }

/**
 * Finds the declaration of the contract route a request reached, as Hono's router would match its
 * method and path; contract routes are served together, so their declarations are not routes.
 */
export function contractTokenRoutes(routes: readonly ContractTokenRoute[]) {
  const router = new TrieRouter<TokenRoute>()
  for (const { method, path, route } of routes) {
    router.add(method, path.replace(/\{(\+?)(\w+)\}/g, ':$2'), route)
  }
  // HEAD takes what GET declares, as Hono routes HEAD through GET.
  return (context: Context): TokenRoute | undefined => {
    const method = context.req.method === 'HEAD' ? 'GET' : context.req.method
    return router.match(method, context.req.path)[0][0]?.[0]
  }
}

/** Whether `input` carries route parameters, as a contract route's input does. */
function routeParameters(input: unknown): Partial<Record<string, unknown>> {
  if (typeof input !== 'object' || input === null || !('params' in input)) return {}
  const { params } = input
  return typeof params === 'object' && params !== null ? params : {}
}

/**
 * Holds an app's token to its grant on contract routes: the workspace, document, or upload a route
 * names must be within it, or the route answers as if it were absent. `routes` are the declarations
 * of one contract's procedures, by name.
 */
export function grantReach(routes: Partial<Record<string, TokenRoute>>) {
  return async <T>(
    options: {
      path: readonly string[]
      context: { actor: CloudActor; grantReach?: GrantReach }
      next: () => Promise<T>
    },
    input: unknown
  ): Promise<T> => {
    const route = routes[options.path.at(-1) ?? '']
    if (!options.context.actor.grant || !route || route.target === 'account') {
      return options.next()
    }
    const reach = options.context.grantReach
    // Middleware runs before the input is validated, so the ID is checked and spelled as the
    // route's own schema would: one that is not a UUID names nothing and never reaches a query.
    const id = v.safeParse(uuidParamSchema, routeParameters(input)[PARAMETERS[route.target]])
    if (!reach || !id.success || !(await reach(route.target, id.output))) {
      throw new ORPCError('not_found')
    }
    return options.next()
  }
}

/** Whether a token's scopes cover the one a route takes; writing includes reading. */
export function scopesAllow(scopes: readonly CloudTokenScope[], needed: CloudTokenScope): boolean {
  return (
    scopes.includes(needed) || (needed === 'documents:read' && scopes.includes('documents:write'))
  )
}

export type TokenRouteRefusal = 'not-declared' | 'insufficient-scope' | 'outside-grant'

/** Why a token may not take the route it reached, or undefined when it may. */
export function refuseTokenRoute(
  actor: CloudActor,
  route: TokenRoute | undefined
): TokenRouteRefusal | undefined {
  if (!route) return 'not-declared'
  if (!scopesAllow(actor.scopes ?? [], route.scope)) return 'insufficient-scope'
  if (actor.grant && route.target === 'account' && !route.narrowsToGrant) return 'outside-grant'
  return undefined
}

/** What a signed-in contract route knows of its request: the actor, and an app's grant reach. */
export type SignedInProcedureContext = { actor: CloudActor; grantReach?: GrantReach }
