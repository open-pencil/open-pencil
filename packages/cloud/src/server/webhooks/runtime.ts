import type { CloudDatabase } from '#cloud/server/db'
import type { TransactionalEmailService } from '#cloud/server/email/types'
import type { CloudPolicyContext } from '#cloud/server/policy/keys'
import type { CloudPolicy } from '#cloud/server/policy/policy'
import type { Kysely } from 'kysely'

import { createWebhookDeliveryService, type WebhookDeliveryService } from './delivery'
import { notifyWebhookPaused } from './notify'
import { webhooksAllowedBy } from './plan'
import type { WebhookTransport } from './transport'

/**
 * Webhook delivery as a runtime runs it: through its transport, telling a workspace's admins by
 * email when an endpoint is paused, where the server sends email.
 */
export function createWebhookDeliveries(
  database: Kysely<CloudDatabase>,
  config: {
    authSecret: string
    publicURL: string
    deployment: CloudPolicyContext['deploymentMode']
  },
  services: {
    transport: WebhookTransport
    policy: CloudPolicy
    email?: TransactionalEmailService
  }
): WebhookDeliveryService {
  const { email } = services
  return createWebhookDeliveryService(database, {
    encryptionSecret: config.authSecret,
    transport: services.transport,
    webhooksAllowed: webhooksAllowedBy(database, services.policy, config.deployment),
    onPaused: email
      ? (pause, transaction) => notifyWebhookPaused(transaction, email, config.publicURL, pause)
      : undefined
  })
}
