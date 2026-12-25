import type {
  CreateWebhookEndpointInput,
  UpdateWebhookEndpointInput,
  WebhookDelivery,
  WebhookEndpoint,
  WebhookEndpointSecret
} from '#cloud/contract'

import type { CloudContractClient } from './contract'

/** A workspace's webhook endpoints, which only its admins reach, and what was sent to each. */
export function createWebhookRequests(contract: CloudContractClient['webhooks']) {
  return {
    async listWebhooks(workspaceId: string): Promise<WebhookEndpoint[]> {
      return (await contract.list({ params: { workspaceId } })).endpoints
    },
    /** A new endpoint, with the signing secret the server shows only now. */
    createWebhook(
      workspaceId: string,
      input: CreateWebhookEndpointInput
    ): Promise<WebhookEndpointSecret> {
      return contract.create({ params: { workspaceId }, body: input })
    },
    async updateWebhook(
      workspaceId: string,
      endpointId: string,
      input: UpdateWebhookEndpointInput
    ): Promise<WebhookEndpoint> {
      return (await contract.update({ params: { workspaceId, endpointId }, body: input })).endpoint
    },
    async deleteWebhook(workspaceId: string, endpointId: string): Promise<void> {
      await contract.remove({ params: { workspaceId, endpointId } })
    },
    /** A new signing secret; the old one keeps signing beside it for a day. */
    rotateWebhookSecret(workspaceId: string, endpointId: string): Promise<WebhookEndpointSecret> {
      return contract.rotateSecret({ params: { workspaceId, endpointId } })
    },
    async testWebhook(workspaceId: string, endpointId: string): Promise<WebhookDelivery> {
      return (await contract.test({ params: { workspaceId, endpointId } })).delivery
    },
    async listWebhookDeliveries(
      workspaceId: string,
      endpointId: string
    ): Promise<WebhookDelivery[]> {
      return (await contract.deliveries({ params: { workspaceId, endpointId } })).deliveries
    },
    async redeliverWebhook(
      workspaceId: string,
      endpointId: string,
      deliveryId: string
    ): Promise<WebhookDelivery> {
      return (await contract.redeliver({ params: { workspaceId, endpointId, deliveryId } }))
        .delivery
    }
  }
}
