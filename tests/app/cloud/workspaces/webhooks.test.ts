import { beforeEach, describe, expect, test } from 'bun:test'

import { CloudAPIError } from '@open-pencil/cloud/client'
import type {
  CreateWebhookEndpointInput,
  UpdateWebhookEndpointInput,
  WebhookDelivery,
  WebhookEndpoint,
  WorkspaceEntitlements
} from '@open-pencil/cloud/contract'
import { createDeferred } from '@open-pencil/std/async'

import {
  closeWorkspaceWebhooks,
  createWorkspaceWebhook,
  deleteWorkspaceWebhook,
  editWebhook,
  openWorkspaceWebhooks,
  redeliverWorkspaceWebhook,
  rotateWorkspaceWebhookSecret,
  setWorkspaceWebhookEnabled,
  showWebhook,
  testWorkspaceWebhook,
  updateWorkspaceWebhook,
  webhookDeliveries,
  webhookDeliveriesLoading,
  webhookEndpoints,
  webhookSecret,
  webhooksBusy,
  webhooksIncluded,
  webhooksShown,
  webhooksFailure,
  webhooksLoading,
  webhookView,
  type WebhookClient
} from '@/app/cloud/workspaces/webhooks'

const WORKSPACE = 'workspace-1'
const CREATED_AT = '2026-12-18T09:00:00.000Z'

function entitlements(webhooks: boolean): WorkspaceEntitlements {
  return {
    features: {
      links: true,
      guestView: true,
      guestEdit: true,
      guestPresence: true,
      collaboration: true,
      revisionHistory: true,
      cloudServices: false,
      webhooks
    },
    limits: {
      maximumFileBytes: 1,
      maximumStorageBytes: null,
      maximumParticipants: null,
      monthlyCreditAllowance: null
    },
    usage: { committedStorageBytes: 0, reservedStorageBytes: 0 }
  }
}

function endpoint(id: string, url = `https://hooks.example/${id}`): WebhookEndpoint {
  return {
    id,
    url,
    description: '',
    events: ['comment.created'],
    includeCommentText: false,
    paused: null,
    failingSince: null,
    createdAt: CREATED_AT
  }
}

function delivery(id: string): WebhookDelivery {
  return {
    id,
    eventId: `event-${id}`,
    type: 'webhook.ping',
    status: 'delivered',
    attempts: 1,
    responseStatus: 200,
    error: null,
    createdAt: CREATED_AT,
    deliveredAt: CREATED_AT,
    nextAttemptAt: null
  }
}

/** A server holding one workspace's webhooks in memory, recording what it was asked. */
function fakeServer(options: { webhooks?: boolean; refuse?: CloudAPIError } = {}) {
  const endpoints: WebhookEndpoint[] = []
  const deliveries = new Map<string, WebhookDelivery[]>()
  const calls: string[] = []
  let made = 0
  const find = (endpointId: string) => {
    const found = endpoints.find((entry) => entry.id === endpointId)
    if (!found) throw new CloudAPIError('Not found', 404, 'not_found')
    return found
  }
  const client: WebhookClient = {
    getWorkspaceEntitlements: async () => entitlements(options.webhooks ?? true),
    listWebhooks: async (workspaceId) => {
      calls.push(`list ${workspaceId}`)
      return [...endpoints]
    },
    createWebhook: async (workspaceId, input: CreateWebhookEndpointInput) => {
      calls.push(`create ${workspaceId} ${input.url}`)
      if (options.refuse) throw options.refuse
      made += 1
      const created = { ...endpoint(`endpoint-${made}`, input.url), events: input.events }
      endpoints.push(created)
      return { endpoint: created, secret: `whsec_secret${made}` }
    },
    updateWebhook: async (_workspaceId, endpointId, input: UpdateWebhookEndpointInput) => {
      calls.push(`update ${endpointId} ${JSON.stringify(input)}`)
      const found = find(endpointId)
      if (input.url) found.url = input.url
      if (input.enabled !== undefined) found.paused = input.enabled ? null : 'disabled'
      return found
    },
    deleteWebhook: async (_workspaceId, endpointId) => {
      calls.push(`delete ${endpointId}`)
      endpoints.splice(endpoints.indexOf(find(endpointId)), 1)
    },
    rotateWebhookSecret: async (_workspaceId, endpointId) => {
      calls.push(`rotate ${endpointId}`)
      return { endpoint: find(endpointId), secret: 'whsec_rotated' }
    },
    testWebhook: async (_workspaceId, endpointId) => {
      calls.push(`test ${endpointId}`)
      const sent = delivery(`delivery-${endpointId}`)
      deliveries.set(endpointId, [sent, ...(deliveries.get(endpointId) ?? [])])
      return sent
    },
    listWebhookDeliveries: async (_workspaceId, endpointId) => deliveries.get(endpointId) ?? [],
    redeliverWebhook: async (_workspaceId, endpointId, deliveryId) => {
      calls.push(`redeliver ${endpointId} ${deliveryId}`)
      return delivery(deliveryId)
    }
  }
  return { client, endpoints, calls }
}

const input: CreateWebhookEndpointInput = {
  url: 'https://hooks.example/design',
  description: 'Design channel',
  events: ['status.changed'],
  includeCommentText: false
}

describe('workspace webhooks', () => {
  beforeEach(() => closeWorkspaceWebhooks())

  test('lists the webhooks of a workspace whose plan has them', async () => {
    const server = fakeServer()
    server.endpoints.push(endpoint('existing'))
    await openWorkspaceWebhooks(server.client, WORKSPACE)
    expect(webhooksIncluded.value).toBe(true)
    expect(webhooksShown.value).toBe(true)
    expect(webhooksLoading.value).toBe(false)
    expect(webhookEndpoints.value?.map((entry) => entry.id)).toEqual(['existing'])
  })

  test('hides the tab of a workspace whose plan has no webhooks and that has none', async () => {
    const server = fakeServer({ webhooks: false })
    await openWorkspaceWebhooks(server.client, WORKSPACE)
    expect(webhooksIncluded.value).toBe(false)
    expect(webhooksShown.value).toBe(false)
  })

  test('still lists the webhooks left after the plan lost them, to turn off or delete', async () => {
    const server = fakeServer({ webhooks: false })
    server.endpoints.push(endpoint('left'))
    await openWorkspaceWebhooks(server.client, WORKSPACE)
    expect(webhooksIncluded.value).toBe(false)
    expect(webhooksShown.value).toBe(true)
    expect(webhookEndpoints.value?.map((entry) => entry.id)).toEqual(['left'])

    expect(await setWorkspaceWebhookEnabled('left', false)).toBe(true)
    expect(webhookEndpoints.value?.[0]?.paused).toBe('disabled')
    expect(await deleteWorkspaceWebhook('left')).toBe(true)
    expect(webhookEndpoints.value).toEqual([])
    // The tab stays while it is open, though nothing is left in it.
    expect(webhooksShown.value).toBe(true)
  })

  test('shows the tab of a plan with webhooks, and why, when its list does not load', async () => {
    const server = fakeServer()
    await openWorkspaceWebhooks(
      {
        ...server.client,
        listWebhooks: async () => {
          throw new CloudAPIError('Unavailable', 503)
        }
      },
      WORKSPACE
    )
    expect(webhooksShown.value).toBe(true)
    expect(webhooksIncluded.value).toBe(true)
    expect(webhooksFailure.value).toBe('unavailable')
    expect(webhooksLoading.value).toBe(false)
  })

  test('shows an endpoint as turned off when listing them again fails', async () => {
    const server = fakeServer()
    server.endpoints.push(endpoint('a'))
    let lists = 0
    await openWorkspaceWebhooks(
      {
        ...server.client,
        listWebhooks: async (workspaceId) => {
          lists += 1
          if (lists > 1) throw new CloudAPIError('Unavailable', 503)
          return server.client.listWebhooks(workspaceId)
        },
        updateWebhook: async () => ({ ...endpoint('a'), paused: 'disabled' })
      },
      WORKSPACE
    )
    expect(await setWorkspaceWebhookEnabled('a', false)).toBe(true)
    expect(webhookEndpoints.value?.map((entry) => entry.paused)).toEqual(['disabled'])
    expect(webhooksFailure.value).toBe('unavailable')
  })

  test('names a send to a paused webhook', async () => {
    const server = fakeServer()
    server.endpoints.push(endpoint('paused'))
    await openWorkspaceWebhooks(
      {
        ...server.client,
        testWebhook: async () => {
          throw new CloudAPIError('Paused', 409, 'webhook_paused')
        }
      },
      WORKSPACE
    )
    expect(await testWorkspaceWebhook('paused')).toBe(false)
    expect(webhooksFailure.value).toBe('paused')
  })

  test('keeps the secret of a new webhook when listing them again fails', async () => {
    const server = fakeServer()
    await openWorkspaceWebhooks(
      {
        ...server.client,
        listWebhooks: async (workspaceId) => {
          if (server.endpoints.length) throw new CloudAPIError('Down', 503)
          return server.client.listWebhooks(workspaceId)
        }
      },
      WORKSPACE
    )
    editWebhook(null)
    expect(await createWorkspaceWebhook(input)).toBe(true)
    expect(webhookSecret.value).toEqual({ endpointId: 'endpoint-1', secret: 'whsec_secret1' })
    expect(webhookView.value).toEqual({ kind: 'endpoint', endpointId: 'endpoint-1' })
    expect(webhookEndpoints.value?.map((entry) => entry.id)).toEqual(['endpoint-1'])
    expect(webhooksFailure.value).toBe('unavailable')
  })

  test('leaves another workspace alone when a change in the last one finishes', async () => {
    const slow = fakeServer()
    slow.endpoints.push(endpoint('old'))
    const held = createDeferred<undefined>()
    await openWorkspaceWebhooks(
      {
        ...slow.client,
        rotateWebhookSecret: async (workspaceId, endpointId) => {
          await held.promise
          return slow.client.rotateWebhookSecret(workspaceId, endpointId)
        }
      },
      'workspace-old'
    )
    await showWebhook('old')
    const rotating = rotateWorkspaceWebhookSecret('old')

    const fast = fakeServer()
    fast.endpoints.push(endpoint('new'))
    const updating = createDeferred<undefined>()
    await openWorkspaceWebhooks(
      {
        ...fast.client,
        updateWebhook: async (workspaceId, endpointId, change) => {
          await updating.promise
          return fast.client.updateWebhook(workspaceId, endpointId, change)
        }
      },
      'workspace-new'
    )
    await showWebhook('new')
    const busy = updateWorkspaceWebhook('new', { description: 'Started meanwhile' })
    held.resolve(undefined)
    expect(await rotating).toBe(true)
    expect(webhookSecret.value).toBeNull()
    expect(webhookView.value).toEqual({ kind: 'endpoint', endpointId: 'new' })
    expect(webhookEndpoints.value?.map((entry) => entry.id)).toEqual(['new'])
    // The new workspace's own change is still running, so it stays busy.
    expect(webhooksBusy.value).toBe(true)
    updating.resolve(undefined)
    await busy
    expect(webhooksBusy.value).toBe(false)
  })

  test('shows the deliveries of the webhook opened last, whichever answers first', async () => {
    const server = fakeServer()
    server.endpoints.push(endpoint('a'), endpoint('b'))
    const first = createDeferred<WebhookDelivery[]>()
    await openWorkspaceWebhooks(
      {
        ...server.client,
        listWebhookDeliveries: async (_workspaceId, endpointId) =>
          endpointId === 'a' ? first.promise : [delivery('for-b')]
      },
      WORKSPACE
    )
    const openingA = showWebhook('a')
    await showWebhook('b')
    expect(webhookDeliveries.value).toEqual({ endpointId: 'b', deliveries: [delivery('for-b')] })
    first.resolve([delivery('for-a')])
    await openingA
    expect(webhookDeliveries.value?.endpointId).toBe('b')
    expect(webhookDeliveriesLoading.value).toBe(false)
  })

  test('shows a new webhook with its secret, which leaving it forgets', async () => {
    const server = fakeServer()
    await openWorkspaceWebhooks(server.client, WORKSPACE)
    editWebhook(null)
    expect(await createWorkspaceWebhook(input)).toBe(true)
    expect(webhookView.value).toEqual({ kind: 'endpoint', endpointId: 'endpoint-1' })
    expect(webhookSecret.value).toEqual({ endpointId: 'endpoint-1', secret: 'whsec_secret1' })
    expect(webhookEndpoints.value?.map((entry) => entry.url)).toEqual([input.url])

    editWebhook('endpoint-1')
    expect(webhookSecret.value).toBeNull()
  })

  test('keeps the form open when the server refuses the address', async () => {
    const server = fakeServer({
      refuse: new CloudAPIError('Refused', 422, 'webhook_address_refused')
    })
    await openWorkspaceWebhooks(server.client, WORKSPACE)
    editWebhook(null)
    expect(await createWorkspaceWebhook(input)).toBe(false)
    expect(webhooksFailure.value).toBe('address-refused')
    expect(webhookView.value).toEqual({ kind: 'form', endpointId: null })
  })

  test('names the limit and a plan without webhooks', async () => {
    const limited = fakeServer({ refuse: new CloudAPIError('Full', 409, 'webhook_limit_reached') })
    await openWorkspaceWebhooks(limited.client, WORKSPACE)
    await createWorkspaceWebhook(input)
    expect(webhooksFailure.value).toBe('limit-reached')

    const unplanned = fakeServer({ refuse: new CloudAPIError('No', 403, 'feature_unavailable') })
    await openWorkspaceWebhooks(unplanned.client, WORKSPACE)
    await createWorkspaceWebhook(input)
    expect(webhooksFailure.value).toBe('plan')
  })

  test('turns a webhook back on only when asked, and shows it after saving', async () => {
    const server = fakeServer()
    await openWorkspaceWebhooks(server.client, WORKSPACE)
    await createWorkspaceWebhook(input)
    editWebhook('endpoint-1')
    expect(await updateWorkspaceWebhook('endpoint-1', { enabled: false })).toBe(true)
    expect(webhookView.value).toEqual({ kind: 'endpoint', endpointId: 'endpoint-1' })
    expect(webhookEndpoints.value?.[0]?.paused).toBe('disabled')
    expect(server.calls).toContain('update endpoint-1 {"enabled":false}')
  })

  test('shows the secret a rotation made', async () => {
    const server = fakeServer()
    await openWorkspaceWebhooks(server.client, WORKSPACE)
    await createWorkspaceWebhook(input)
    await rotateWorkspaceWebhookSecret('endpoint-1')
    expect(webhookSecret.value).toEqual({ endpointId: 'endpoint-1', secret: 'whsec_rotated' })
  })

  test('lists a test delivery once sent, and sends one again', async () => {
    const server = fakeServer()
    await openWorkspaceWebhooks(server.client, WORKSPACE)
    await createWorkspaceWebhook(input)
    await showWebhook('endpoint-1')
    expect(webhookDeliveries.value).toEqual({ endpointId: 'endpoint-1', deliveries: [] })

    expect(await testWorkspaceWebhook('endpoint-1')).toBe(true)
    expect(webhookDeliveries.value?.deliveries.map((entry) => entry.id)).toEqual([
      'delivery-endpoint-1'
    ])

    expect(await redeliverWorkspaceWebhook('endpoint-1', 'delivery-endpoint-1')).toBe(true)
    expect(server.calls).toContain('redeliver endpoint-1 delivery-endpoint-1')
  })

  test('goes back to the list once a webhook is deleted', async () => {
    const server = fakeServer()
    await openWorkspaceWebhooks(server.client, WORKSPACE)
    await createWorkspaceWebhook(input)
    expect(await deleteWorkspaceWebhook('endpoint-1')).toBe(true)
    expect(webhookView.value).toEqual({ kind: 'list' })
    expect(webhookEndpoints.value).toEqual([])
    expect(webhookSecret.value).toBeNull()
  })

  test('ignores answers for a workspace the dialog no longer shows', async () => {
    const slow = fakeServer()
    slow.endpoints.push(endpoint('old'))
    const fast = fakeServer()
    fast.endpoints.push(endpoint('new'))
    const first = openWorkspaceWebhooks(slow.client, 'workspace-old')
    await openWorkspaceWebhooks(fast.client, 'workspace-new')
    await first
    expect(webhookEndpoints.value?.map((entry) => entry.id)).toEqual(['new'])
  })
})
