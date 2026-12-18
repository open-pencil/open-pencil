import { ref, shallowRef } from 'vue'

import { CloudAPIError, type CloudAPIClient } from '@open-pencil/cloud/client'
import type {
  CreateWebhookEndpointInput,
  UpdateWebhookEndpointInput,
  WebhookDelivery,
  WebhookEndpoint
} from '@open-pencil/cloud/contract'

/** The requests the Webhooks tab makes, which tests answer with a fake client. */
export type WebhookClient = Pick<
  CloudAPIClient,
  | 'getWorkspaceEntitlements'
  | 'listWebhooks'
  | 'createWebhook'
  | 'updateWebhook'
  | 'deleteWebhook'
  | 'rotateWebhookSecret'
  | 'testWebhook'
  | 'listWebhookDeliveries'
  | 'redeliverWebhook'
>

/** Why a webhook change did not go through, in terms the Webhooks tab explains. */
export type WebhookFailure =
  | 'address-refused'
  | 'limit-reached'
  | 'plan'
  | 'forbidden'
  | 'not-found'
  | 'unavailable'

/** What the Webhooks tab shows: the list, one endpoint with its deliveries, or the form. */
export type WebhookView =
  | { kind: 'list' }
  | { kind: 'endpoint'; endpointId: string }
  /** The form; `endpointId` is `null` for a new endpoint. */
  | { kind: 'form'; endpointId: string | null }

/** A signing secret the server shows only once, after creating an endpoint or rotating it. */
export type WebhookSecret = { endpointId: string; secret: string }

function failureOf(error: unknown): WebhookFailure {
  if (!(error instanceof CloudAPIError)) return 'unavailable'
  if (error.code === 'webhook_address_refused') return 'address-refused'
  if (error.code === 'webhook_limit_reached') return 'limit-reached'
  if (error.code === 'feature_unavailable') return 'plan'
  if (error.status === 403) return 'forbidden'
  if (error.status === 404) return 'not-found'
  return 'unavailable'
}

type WebhooksTarget = { client: WebhookClient; workspaceId: string }

const target = shallowRef<WebhooksTarget | null>(null)
/** Whether the workspace's plan has webhooks, so its admins see the tab. */
export const webhooksAvailable = ref(false)
export const webhookEndpoints = shallowRef<WebhookEndpoint[] | null>(null)
export const webhooksLoading = ref(false)
export const webhooksBusy = ref(false)
export const webhooksFailure = ref<WebhookFailure | null>(null)
export const webhookView = shallowRef<WebhookView>({ kind: 'list' })
export const webhookSecret = shallowRef<WebhookSecret | null>(null)
/** The recent deliveries of the endpoint shown, newest first. */
export const webhookDeliveries = shallowRef<{
  endpointId: string
  deliveries: WebhookDelivery[]
} | null>(null)
export const webhookDeliveriesLoading = ref(false)

async function reload(current: WebhooksTarget): Promise<void> {
  const endpoints = await current.client.listWebhooks(current.workspaceId)
  if (target.value === current) webhookEndpoints.value = endpoints
}

/**
 * Starts the Webhooks tab for a workspace its person administers: reads whether its plan has
 * webhooks and, when it does, lists them. Members opens it beside the members list.
 */
export async function openWorkspaceWebhooks(
  client: WebhookClient,
  workspaceId: string
): Promise<void> {
  const current = { client, workspaceId }
  target.value = current
  webhooksAvailable.value = false
  webhookEndpoints.value = null
  webhooksFailure.value = null
  webhooksBusy.value = false
  webhookView.value = { kind: 'list' }
  webhookSecret.value = null
  webhookDeliveries.value = null
  webhooksLoading.value = true
  try {
    const entitlements = await client.getWorkspaceEntitlements(workspaceId)
    if (target.value !== current) return
    webhooksAvailable.value = entitlements.features.webhooks
    if (webhooksAvailable.value) await reload(current)
  } catch (error) {
    if (target.value === current) webhooksFailure.value = failureOf(error)
  } finally {
    if (target.value === current) webhooksLoading.value = false
  }
}

/** Forgets the workspace, as for one whose person does not administer it. */
export function closeWorkspaceWebhooks(): void {
  target.value = null
  webhooksAvailable.value = false
  webhookEndpoints.value = null
  webhooksFailure.value = null
  webhookSecret.value = null
  webhookDeliveries.value = null
  webhookView.value = { kind: 'list' }
}

/** Runs one change to the workspace's webhooks, then lists them again; false when refused. */
async function change(action: (context: WebhooksTarget) => Promise<void>): Promise<boolean> {
  const current = target.value
  if (!current || webhooksBusy.value) return false
  webhooksBusy.value = true
  webhooksFailure.value = null
  try {
    await action(current)
    await reload(current)
    return true
  } catch (error) {
    if (target.value === current) webhooksFailure.value = failureOf(error)
    return false
  } finally {
    webhooksBusy.value = false
  }
}

export function showWebhookList(): void {
  webhookView.value = { kind: 'list' }
  webhookSecret.value = null
  webhooksFailure.value = null
}

/** Opens the form, for a new endpoint when `endpointId` is `null`. */
export function editWebhook(endpointId: string | null): void {
  webhookView.value = { kind: 'form', endpointId }
  webhookSecret.value = null
  webhooksFailure.value = null
}

/** Shows one endpoint, and reads what was last sent to it. */
export function showWebhook(endpointId: string): Promise<void> {
  if (webhookSecret.value?.endpointId !== endpointId) webhookSecret.value = null
  webhooksFailure.value = null
  webhookView.value = { kind: 'endpoint', endpointId }
  if (webhookDeliveries.value?.endpointId !== endpointId) webhookDeliveries.value = null
  return loadWebhookDeliveries(endpointId)
}

export async function loadWebhookDeliveries(endpointId: string): Promise<void> {
  const current = target.value
  if (!current) return
  webhookDeliveriesLoading.value = true
  try {
    const deliveries = await current.client.listWebhookDeliveries(current.workspaceId, endpointId)
    if (target.value === current) webhookDeliveries.value = { endpointId, deliveries }
  } catch (error) {
    if (target.value === current) webhooksFailure.value = failureOf(error)
  } finally {
    webhookDeliveriesLoading.value = false
  }
}

/** Adds an endpoint and shows it with its signing secret, which can't be read again. */
export function createWorkspaceWebhook(input: CreateWebhookEndpointInput): Promise<boolean> {
  return change(async ({ client, workspaceId }) => {
    const created = await client.createWebhook(workspaceId, input)
    webhookSecret.value = { endpointId: created.endpoint.id, secret: created.secret }
    webhookDeliveries.value = { endpointId: created.endpoint.id, deliveries: [] }
    webhookView.value = { kind: 'endpoint', endpointId: created.endpoint.id }
  })
}

export function updateWorkspaceWebhook(
  endpointId: string,
  input: UpdateWebhookEndpointInput
): Promise<boolean> {
  return change(async ({ client, workspaceId }) => {
    await client.updateWebhook(workspaceId, endpointId, input)
    webhookView.value = { kind: 'endpoint', endpointId }
  })
}

export function deleteWorkspaceWebhook(endpointId: string): Promise<boolean> {
  return change(async ({ client, workspaceId }) => {
    await client.deleteWebhook(workspaceId, endpointId)
    webhookSecret.value = null
    webhookDeliveries.value = null
    webhookView.value = { kind: 'list' }
  })
}

/** Makes a new signing secret; the old one keeps signing beside it for a day. */
export function rotateWorkspaceWebhookSecret(endpointId: string): Promise<boolean> {
  return change(async ({ client, workspaceId }) => {
    const rotated = await client.rotateWebhookSecret(workspaceId, endpointId)
    webhookSecret.value = { endpointId, secret: rotated.secret }
  })
}

/** Sends a `webhook.ping` now, which then heads the endpoint's deliveries. */
export async function testWorkspaceWebhook(endpointId: string): Promise<boolean> {
  const sent = await change(({ client, workspaceId }) =>
    client.testWebhook(workspaceId, endpointId).then(() => undefined)
  )
  if (sent) await loadWebhookDeliveries(endpointId)
  return sent
}

export async function redeliverWorkspaceWebhook(
  endpointId: string,
  deliveryId: string
): Promise<boolean> {
  const sent = await change(({ client, workspaceId }) =>
    client.redeliverWebhook(workspaceId, endpointId, deliveryId).then(() => undefined)
  )
  if (sent) await loadWebhookDeliveries(endpointId)
  return sent
}
