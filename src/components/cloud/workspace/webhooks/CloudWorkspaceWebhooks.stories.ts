import { expect, fn, userEvent, within } from 'storybook/test'

import type { WebhookDelivery, WebhookEndpoint } from '@open-pencil/cloud/contract'

import type { WebhookView } from '@/app/cloud/workspaces/webhooks'

import preview from '#storybook/preview'

import CloudWorkspaceWebhooks from './CloudWorkspaceWebhooks.vue'

type Args = {
  endpoints: WebhookEndpoint[] | null
  view: WebhookView
  secret: string | null
  deliveries: WebhookDelivery[] | null
  failure: string | null
  addressRefused: string | null
  included: boolean
  onEdit: (endpointId: string | null) => void
  onCreate: (input: unknown) => void
  onShow: (endpointId: string) => void
}

const CREATED_AT = '2026-12-01T09:00:00.000Z'
/** Not a real secret: words, so it reads as an example. */
const EXAMPLE_SECRET = 'whsec_example-secret-for-storybook'

function endpoint(
  id: string,
  url: string,
  paused: WebhookEndpoint['paused'],
  description = ''
): WebhookEndpoint {
  return {
    id,
    url,
    description,
    events: ['document.changed', 'status.changed', 'comment.created'],
    includeCommentText: false,
    paused,
    failingSince: paused === 'failing' ? CREATED_AT : null,
    createdAt: CREATED_AT
  }
}

const endpoints: WebhookEndpoint[] = [
  endpoint('active', 'https://hooks.chat.example/T024/B19', null, 'Post to the design channel'),
  endpoint('off', 'https://ci.example/hooks/export', 'disabled', 'Export on Ready for dev'),
  endpoint('failing', 'https://tracker.example/api/webhooks/openpencil', 'failing'),
  endpoint('gone', 'https://old.example/hook', 'gone')
]

const deliveries: WebhookDelivery[] = [
  {
    id: 'delivery-1',
    eventId: 'event-1',
    type: 'webhook.ping',
    status: 'delivered',
    attempts: 1,
    responseStatus: 200,
    error: null,
    createdAt: '2026-12-18T08:58:00.000Z',
    deliveredAt: '2026-12-18T08:58:01.000Z',
    nextAttemptAt: null
  },
  {
    id: 'delivery-2',
    eventId: 'event-2',
    type: 'status.changed',
    status: 'failed',
    attempts: 8,
    responseStatus: 500,
    error: null,
    createdAt: '2026-12-17T14:10:00.000Z',
    deliveredAt: null,
    nextAttemptAt: null
  },
  {
    id: 'delivery-3',
    eventId: 'event-3',
    type: 'comment.created',
    status: 'pending',
    attempts: 2,
    responseStatus: null,
    error: 'timeout',
    createdAt: '2026-12-17T13:00:00.000Z',
    deliveredAt: null,
    nextAttemptAt: '2026-12-18T10:00:00.000Z'
  }
]

const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Cloud/Workspace Webhooks',
  tags: ['autodocs'],
  args: {
    endpoints,
    view: { kind: 'list' },
    secret: null,
    deliveries: null,
    failure: null,
    addressRefused: null,
    included: true,
    onEdit: fn(),
    onCreate: fn(),
    onShow: fn()
  },
  render: (args) => ({
    components: { CloudWorkspaceWebhooks },
    setup: () => ({ args }),
    template: `
      <div class="w-128 p-4">
        <CloudWorkspaceWebhooks
          :endpoints="args.endpoints"
          :view="args.view"
          :secret="args.secret"
          :deliveries="args.deliveries"
          :failure="args.failure"
          :address-refused="args.addressRefused"
          :included="args.included"
          @edit="args.onEdit"
          @create="args.onCreate"
          @show="args.onShow"
        />
      </div>`
  })
})

export const List = meta.story({
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: /hooks\.chat\.example/ }))
    await expect(args.onShow).toHaveBeenCalledWith('active')
  }
})

export const Empty = meta.story({
  args: { endpoints: [] },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Add webhook' }))
    await expect(args.onEdit).toHaveBeenCalledWith(null)
  }
})

export const AtLimit = meta.story({
  args: {
    endpoints: Array.from({ length: 10 }, (_, index) =>
      endpoint(`endpoint-${index}`, `https://hooks.example/${index}`, null)
    )
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('button', { name: 'Add webhook' })).toBeDisabled()
  }
})

export const AddForm = meta.story({
  args: { view: { kind: 'form', endpointId: null } },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement)
    const address = canvas.getByRole('textbox', { name: 'Address' })
    await userEvent.type(address, 'hooks.example.com')
    await userEvent.click(canvas.getByRole('button', { name: 'Add' }))
    await expect(address).toHaveAttribute('aria-invalid', 'true')
    await expect(address).toHaveFocus()
    await expect(args.onCreate).not.toHaveBeenCalled()
  }
})

export const EditForm = meta.story({
  args: {
    view: { kind: 'form', endpointId: 'failing' },
    addressRefused: null
  }
})

export const SecretShown = meta.story({
  args: {
    view: { kind: 'endpoint', endpointId: 'active' },
    secret: EXAMPLE_SECRET,
    deliveries
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(EXAMPLE_SECRET)).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Copy secret' })).toBeVisible()
  }
})

/** Checks an endpoint view offers nothing that would send to it. */
async function offersNoSend(canvasElement: HTMLElement) {
  const canvas = within(canvasElement)
  await expect(canvas.queryByRole('button', { name: 'Send test' })).toBeNull()
  await expect(canvas.queryByRole('button', { name: 'Resend' })).toBeNull()
  return canvas
}

export const Paused = meta.story({
  args: { view: { kind: 'endpoint', endpointId: 'gone' }, deliveries },
  play: async ({ canvasElement }) => {
    await offersNoSend(canvasElement)
  }
})

export const Failure = meta.story({
  args: { failure: 'Couldn’t reach the server. Try again in a moment.' }
})

/** A list that did not load says so, and never that there are no webhooks. */
export const NotLoaded = meta.story({
  args: { endpoints: null, failure: 'Couldn’t reach the server. Try again in a moment.' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(/Couldn’t reach the server/)).toBeVisible()
    await expect(canvas.queryByText('No webhooks yet')).toBeNull()
    await expect(canvas.queryByRole('button', { name: 'Add webhook' })).toBeNull()
  }
})

export const PlanEnded = meta.story({
  args: { included: false },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('button', { name: 'Add webhook' })).toBeNull()
  }
})

export const PlanEndedEndpoint = meta.story({
  args: { included: false, view: { kind: 'endpoint', endpointId: 'active' }, deliveries },
  play: async ({ canvasElement }) => {
    const canvas = await offersNoSend(canvasElement)
    await expect(canvas.getByRole('switch', { name: 'Send requests' })).toBeVisible()
  }
})
