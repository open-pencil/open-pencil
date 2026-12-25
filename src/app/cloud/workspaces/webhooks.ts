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
  | 'paused'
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
  if (error.code === 'webhook_paused') return 'paused'
  if (error.status === 403) return 'forbidden'
  if (error.status === 404) return 'not-found'
  return 'unavailable'
}

/** One opening of the tab for one workspace; a later opening makes a new one. */
type WebhooksTarget = { client: WebhookClient; workspaceId: string }

const target = shallowRef<WebhooksTarget | null>(null)
/** Whether the workspace's plan has webhooks, which adding, editing, and sending need. */
export const webhooksIncluded = ref(false)
export const webhookEndpoints = shallowRef<WebhookEndpoint[] | null>(null)
/**
 * Whether its admins see the tab: while the plan has webhooks, and after it lost them while
 * endpoints remain, so they can still turn them off and delete them. Read as the tab opens, so
 * deleting the last one leaves the tab in place.
 */
export const webhooksShown = ref(false)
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
/** The latest deliveries request; only it may show its answer. */
let deliveriesRequest = 0

const current = (context: WebhooksTarget) => target.value === context

/** Whether the tab still shows the endpoint a request was made for. */
function showing(context: WebhooksTarget, endpointId: string): boolean {
  const view = webhookView.value
  return current(context) && view.kind !== 'list' && view.endpointId === endpointId
}

/** Shows `endpoint` as the server answered it, before the list loads again. */
function keep(endpoint: WebhookEndpoint): void {
  webhookEndpoints.value =
    webhookEndpoints.value?.map((entry) => (entry.id === endpoint.id ? endpoint : entry)) ?? null
}

async function reload(context: WebhooksTarget): Promise<void> {
  const endpoints = await context.client.listWebhooks(context.workspaceId)
  if (current(context)) webhookEndpoints.value = endpoints
}

/**
 * Starts the Webhooks tab for a workspace its person administers: reads whether its plan has
 * webhooks, and lists those it has, which remain to turn off or delete after a plan loses them.
 * Members opens it beside the members list.
 */
export async function openWorkspaceWebhooks(
  client: WebhookClient,
  workspaceId: string
): Promise<void> {
  const context = { client, workspaceId }
  target.value = context
  webhooksIncluded.value = false
  webhooksShown.value = false
  webhookEndpoints.value = null
  webhooksFailure.value = null
  webhooksBusy.value = false
  webhookView.value = { kind: 'list' }
  webhookSecret.value = null
  webhookDeliveries.value = null
  webhookDeliveriesLoading.value = false
  webhooksLoading.value = true
  // Each answer counts on its own: a plan with webhooks shows the tab, and why its list is
  // missing, even when the list does not load.
  const [entitlements, endpoints] = await Promise.allSettled([
    client.getWorkspaceEntitlements(workspaceId),
    client.listWebhooks(workspaceId)
  ])
  if (!current(context)) return
  if (entitlements.status === 'fulfilled') {
    webhooksIncluded.value = entitlements.value.features.webhooks
  } else {
    webhooksFailure.value = failureOf(entitlements.reason)
  }
  if (endpoints.status === 'fulfilled') webhookEndpoints.value = endpoints.value
  else webhooksFailure.value = failureOf(endpoints.reason)
  webhooksShown.value = webhooksIncluded.value || Boolean(webhookEndpoints.value?.length)
  webhooksLoading.value = false
}

/** Forgets the workspace, as for one whose person does not administer it. */
export function closeWorkspaceWebhooks(): void {
  target.value = null
  webhooksIncluded.value = false
  webhooksShown.value = false
  webhookEndpoints.value = null
  webhooksFailure.value = null
  webhooksBusy.value = false
  webhookSecret.value = null
  webhookDeliveries.value = null
  webhookDeliveriesLoading.value = false
  webhookView.value = { kind: 'list' }
}

/**
 * Runs one change to the workspace's webhooks, then lists them again; the workspace it was made
 * in, or `null` when the change was refused. `done` runs only while the tab still shows that
 * workspace, and a list that fails to load afterwards is its own failure, never the change's.
 */
async function change<Result>(
  action: (context: WebhooksTarget) => Promise<Result>,
  done?: (result: Result, context: WebhooksTarget) => void
): Promise<WebhooksTarget | null> {
  const context = target.value
  if (!context || webhooksBusy.value) return null
  webhooksBusy.value = true
  webhooksFailure.value = null
  try {
    let result: Result
    try {
      result = await action(context)
    } catch (error) {
      if (current(context)) webhooksFailure.value = failureOf(error)
      return null
    }
    if (current(context)) done?.(result, context)
    try {
      await reload(context)
    } catch (error) {
      if (current(context)) webhooksFailure.value = failureOf(error)
    }
    return context
  } finally {
    if (current(context)) webhooksBusy.value = false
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

/** Reads again what was last sent to the endpoint shown. */
export async function loadWebhookDeliveries(endpointId: string): Promise<void> {
  const context = target.value
  if (context) await loadDeliveries(context, endpointId)
}

/** Reads what was last sent to an endpoint, shown only while it is the latest request. */
async function loadDeliveries(context: WebhooksTarget, endpointId: string): Promise<void> {
  deliveriesRequest += 1
  const request = deliveriesRequest
  const latest = () => request === deliveriesRequest && showing(context, endpointId)
  webhookDeliveriesLoading.value = true
  try {
    const deliveries = await context.client.listWebhookDeliveries(context.workspaceId, endpointId)
    if (latest()) webhookDeliveries.value = { endpointId, deliveries }
  } catch (error) {
    if (latest()) webhooksFailure.value = failureOf(error)
  } finally {
    if (request === deliveriesRequest) webhookDeliveriesLoading.value = false
  }
}

/**
 * Adds an endpoint and shows it with its signing secret at once, before the list loads again.
 * The secret can't be read again, so it shows even if the tab moved on meanwhile, as long as it
 * still shows the same workspace.
 */
export async function createWorkspaceWebhook(input: CreateWebhookEndpointInput): Promise<boolean> {
  const made = await change(
    ({ client, workspaceId }) => client.createWebhook(workspaceId, input),
    ({ endpoint, secret }) => {
      webhookEndpoints.value = [...(webhookEndpoints.value ?? []), endpoint]
      webhookSecret.value = { endpointId: endpoint.id, secret }
      webhookDeliveries.value = { endpointId: endpoint.id, deliveries: [] }
      webhookView.value = { kind: 'endpoint', endpointId: endpoint.id }
    }
  )
  return made !== null
}

export async function updateWorkspaceWebhook(
  endpointId: string,
  input: UpdateWebhookEndpointInput
): Promise<boolean> {
  const made = await change(
    ({ client, workspaceId }) => client.updateWebhook(workspaceId, endpointId, input),
    (updated, context) => {
      keep(updated)
      if (showing(context, endpointId)) webhookView.value = { kind: 'endpoint', endpointId }
    }
  )
  return made !== null
}

/** Turns an endpoint on, which also resumes one the server paused, or off. */
export function setWorkspaceWebhookEnabled(endpointId: string, enabled: boolean): Promise<boolean> {
  return updateWorkspaceWebhook(endpointId, { enabled })
}

export async function deleteWorkspaceWebhook(endpointId: string): Promise<boolean> {
  const made = await change(
    ({ client, workspaceId }) => client.deleteWebhook(workspaceId, endpointId),
    (_deleted, context) => {
      webhookEndpoints.value =
        webhookEndpoints.value?.filter((entry) => entry.id !== endpointId) ?? null
      if (webhookSecret.value?.endpointId === endpointId) webhookSecret.value = null
      if (webhookDeliveries.value?.endpointId === endpointId) webhookDeliveries.value = null
      if (showing(context, endpointId)) webhookView.value = { kind: 'list' }
    }
  )
  return made !== null
}

/** Makes a new signing secret; the old one keeps signing beside it for a day. */
export async function rotateWorkspaceWebhookSecret(endpointId: string): Promise<boolean> {
  const made = await change(
    ({ client, workspaceId }) => client.rotateWebhookSecret(workspaceId, endpointId),
    ({ endpoint, secret }, context) => {
      keep(endpoint)
      if (showing(context, endpointId)) webhookSecret.value = { endpointId, secret }
    }
  )
  return made !== null
}

/** Sends a `webhook.ping` now, which then heads the endpoint's deliveries. */
export async function testWorkspaceWebhook(endpointId: string): Promise<boolean> {
  const sent = await change(({ client, workspaceId }) =>
    client.testWebhook(workspaceId, endpointId)
  )
  if (sent && showing(sent, endpointId)) await loadDeliveries(sent, endpointId)
  return sent !== null
}

export async function redeliverWorkspaceWebhook(
  endpointId: string,
  deliveryId: string
): Promise<boolean> {
  const sent = await change(({ client, workspaceId }) =>
    client.redeliverWebhook(workspaceId, endpointId, deliveryId)
  )
  if (sent && showing(sent, endpointId)) await loadDeliveries(sent, endpointId)
  return sent !== null
}
