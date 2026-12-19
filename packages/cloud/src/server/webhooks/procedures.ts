import { webhooksContract, type CloudAPIErrorCode } from '#cloud/contract'
import { webhookTokenRoutes } from '#cloud/server/api/tokens'
import { grantReach, type SignedInProcedureContext } from '#cloud/server/tokens'
import { WorkspaceForbiddenError, WorkspaceNotFoundError } from '#cloud/server/workspaces'
import { ORPCError } from '@orpc/client'
import { implement } from '@orpc/server'

import {
  WebhookAddressError,
  WebhookLimitError,
  WebhookNotFoundError,
  WebhookPausedError,
  WebhooksUnavailableError,
  type WebhookEndpointService
} from './endpoints'

/** The code a webhook domain error answers with, or null for any other error. */
function webhookErrorCode(error: unknown): CloudAPIErrorCode | null {
  if (error instanceof WorkspaceNotFoundError || error instanceof WebhookNotFoundError) {
    return 'not_found'
  }
  if (error instanceof WorkspaceForbiddenError) return 'forbidden'
  if (error instanceof WebhooksUnavailableError) return 'feature_unavailable'
  if (error instanceof WebhookLimitError) return 'webhook_limit_reached'
  if (error instanceof WebhookAddressError) return 'webhook_address_refused'
  if (error instanceof WebhookPausedError) return 'webhook_paused'
  return null
}

async function webhookErrors<T>(options: { next: () => Promise<T> }): Promise<T> {
  try {
    return await options.next()
  } catch (error) {
    const code = webhookErrorCode(error)
    if (code) throw new ORPCError(code, { cause: error })
    throw error
  }
}

/** A workspace's webhook endpoints, as the contract describes them, for its admins. */
export function createWebhookProcedures(endpoints: WebhookEndpointService) {
  const routes = implement(webhooksContract)
    .$context<SignedInProcedureContext>()
    .use(grantReach(webhookTokenRoutes))
    .use(webhookErrors)
  return routes.router({
    list: routes.list.handler(async ({ context, input }) => ({
      endpoints: await endpoints.list(context.actor.userId, input.params.workspaceId)
    })),
    create: routes.create.handler(({ context, input }) =>
      endpoints.create(context.actor.userId, input.params.workspaceId, input.body)
    ),
    update: routes.update.handler(async ({ context, input }) => ({
      endpoint: await endpoints.update(
        context.actor.userId,
        input.params.workspaceId,
        input.params.endpointId,
        input.body
      )
    })),
    remove: routes.remove.handler(async ({ context, input }) => {
      await endpoints.remove(
        context.actor.userId,
        input.params.workspaceId,
        input.params.endpointId
      )
    }),
    rotateSecret: routes.rotateSecret.handler(({ context, input }) =>
      endpoints.rotateSecret(
        context.actor.userId,
        input.params.workspaceId,
        input.params.endpointId
      )
    ),
    test: routes.test.handler(async ({ context, input }) => ({
      delivery: await endpoints.test(
        context.actor.userId,
        input.params.workspaceId,
        input.params.endpointId
      )
    })),
    deliveries: routes.deliveries.handler(async ({ context, input }) => ({
      deliveries: await endpoints.deliveries(
        context.actor.userId,
        input.params.workspaceId,
        input.params.endpointId
      )
    })),
    redeliver: routes.redeliver.handler(async ({ context, input }) => ({
      delivery: await endpoints.redeliver(
        context.actor.userId,
        input.params.workspaceId,
        input.params.endpointId,
        input.params.deliveryId
      )
    }))
  })
}
