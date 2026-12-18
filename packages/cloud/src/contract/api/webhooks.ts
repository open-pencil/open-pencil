import { oc } from '@orpc/contract'
import * as v from 'valibot'

import {
  createWebhookEndpointSchema,
  updateWebhookEndpointSchema,
  webhookDeliveryListSchema,
  webhookDeliverySchema,
  webhookEndpointListSchema,
  webhookEndpointSchema,
  webhookEndpointSecretSchema
} from '../webhooks'
import { WEBHOOK_ERRORS } from './errors'
import {
  webhookDeliveryParamsSchema,
  webhookEndpointParamsSchema,
  workspaceParamsSchema
} from './params'
import { at } from './route'

const route = oc.errors(WEBHOOK_ERRORS)
const base = '/workspaces/{workspaceId}/webhooks'
const endpointResultSchema = v.object({ endpoint: webhookEndpointSchema })
const deliveryResultSchema = v.object({ delivery: webhookDeliverySchema })

/** A workspace's webhook endpoints, which its admins manage, and what was sent to each. */
export const webhooksContract = {
  list: route
    .meta(at('GET', base))
    .input(v.object({ params: workspaceParamsSchema }))
    .output(webhookEndpointListSchema),
  create: route
    .meta(at('POST', base, { successStatus: 201 }))
    .input(v.object({ params: workspaceParamsSchema, body: createWebhookEndpointSchema }))
    .output(webhookEndpointSecretSchema),
  update: route
    .meta(at('PATCH', `${base}/{endpointId}`))
    .input(v.object({ params: webhookEndpointParamsSchema, body: updateWebhookEndpointSchema }))
    .output(endpointResultSchema),
  remove: route
    .meta(at('DELETE', `${base}/{endpointId}`, { successStatus: 204 }))
    .input(v.object({ params: webhookEndpointParamsSchema })),
  /** A new secret; the old one keeps signing beside it for a day, so receivers can switch. */
  rotateSecret: route
    .meta(at('POST', `${base}/{endpointId}/secret`))
    .input(v.object({ params: webhookEndpointParamsSchema }))
    .output(webhookEndpointSecretSchema),
  /** Sends `webhook.ping` now, to an endpoint whatever events it subscribes to. */
  test: route
    .meta(at('POST', `${base}/{endpointId}/test`, { successStatus: 201 }))
    .input(v.object({ params: webhookEndpointParamsSchema }))
    .output(deliveryResultSchema),
  deliveries: route
    .meta(at('GET', `${base}/{endpointId}/deliveries`))
    .input(v.object({ params: webhookEndpointParamsSchema }))
    .output(webhookDeliveryListSchema),
  /** Sends a delivery's event again, as a new delivery with the same event ID. */
  redeliver: route
    .meta(
      at('POST', `${base}/{endpointId}/deliveries/{deliveryId}/redeliver`, { successStatus: 201 })
    )
    .input(v.object({ params: webhookDeliveryParamsSchema }))
    .output(deliveryResultSchema)
}
