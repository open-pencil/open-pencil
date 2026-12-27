import { describe, expect, test } from 'bun:test'

import { createCloudTestDatabase } from '#cloud-tests/helpers/database'
import { alice, DELIVERY, setUpWebhook } from '#cloud-tests/helpers/webhooks'
import { WEBHOOK_FAILING_PAUSE_MS, WEBHOOK_MAXIMUM_ATTEMPTS } from '#cloud/server/webhooks'

import { MINUTE_MS } from '@open-pencil/std/timing'

describe('pausing a webhook', () => {
  test('a success clears the failing state', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUpWebhook(runtime, ['document.created'])
      await hook.created()
      const now = new Date()
      hook.answers.push(500)
      await hook.deliveries.deliverPending({ ...DELIVERY, now })
      await hook.deliveries.deliverPending({
        ...DELIVERY,
        now: new Date(now.getTime() + MINUTE_MS)
      })
      expect(await hook.state()).toEqual({ paused: null, failingSince: null })
    } finally {
      await runtime.close()
    }
  })

  test('410 Gone pauses the endpoint, fails what waits for it, and tells its admins', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUpWebhook(runtime, ['document.created'])
      await hook.created()
      await hook.created()
      hook.answers.push(410)
      const result = await hook.deliveries.deliverPending({ ...DELIVERY, batchSize: 1 })
      expect(result).toMatchObject({ claimed: 1, failed: 1 })
      expect((await hook.state()).paused).toBe('gone')
      // Recorded in the same instant, the two may sort either way.
      expect((await hook.rows()).map((row) => `${row.status} ${row.lastError}`).toSorted()).toEqual(
        ['failed endpoint_paused', 'failed gone']
      )
      expect(hook.paused).toEqual([
        {
          endpointId: hook.endpoint.id,
          workspaceId: hook.workspaceId,
          url: hook.endpoint.url,
          reason: 'gone'
        }
      ])
      // Nothing more is recorded for it while it is paused.
      await hook.created()
      expect(await hook.rows()).toHaveLength(2)
    } finally {
      await runtime.close()
    }
  })

  test('an endpoint failing for three days is paused', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUpWebhook(runtime, ['document.created'])
      await hook.created()
      const now = new Date()
      await runtime.database
        .updateTable('webhookEndpoint')
        .set({ failingSince: new Date(now.getTime() - WEBHOOK_FAILING_PAUSE_MS) })
        .execute()
      hook.answers.push(502)
      const result = await hook.deliveries.deliverPending({ ...DELIVERY, now })
      // The pause fails the delivery, which would have been tried again.
      expect(result).toMatchObject({ retrying: 0, failed: 1 })
      expect((await hook.state()).paused).toBe('failing')
      expect(hook.paused.map((pause) => pause.reason)).toEqual(['failing'])
    } finally {
      await runtime.close()
    }
  })

  test('a pause for failing that does not commit leaves its delivery to send again', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUpWebhook(runtime, ['document.created'])
      await hook.created()
      const now = new Date()
      // Its last attempt, which nothing would repeat had it settled without the pause.
      await runtime.database
        .updateTable('webhookDelivery')
        .set({ attemptCount: WEBHOOK_MAXIMUM_ATTEMPTS - 1 })
        .execute()
      await runtime.database
        .updateTable('webhookEndpoint')
        .set({ failingSince: new Date(now.getTime() - WEBHOOK_FAILING_PAUSE_MS) })
        .execute()
      hook.failPause = true
      hook.answers.push(502, 502)
      await expect(hook.deliveries.deliverPending({ ...DELIVERY, now })).rejects.toThrow(
        'No email today'
      )
      expect((await hook.rows())[0]?.status).toBe('sending')

      hook.failPause = false
      const later = new Date(now.getTime() + 2 * DELIVERY.leaseDurationMs)
      await hook.deliveries.deliverPending({ ...DELIVERY, now: later })
      expect((await hook.state()).paused).toBe('failing')
      expect((await hook.rows())[0]?.status).toBe('failed')
    } finally {
      await runtime.close()
    }
  })

  test('a delivery claimed before its endpoint was turned off is not sent', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUpWebhook(runtime, ['document.created'])
      await hook.created()
      await hook.created()
      // The first send turns the endpoint off while the batch still holds the second row.
      hook.onSend.push(async () => {
        await runtime.database.updateTable('webhookEndpoint').set({ paused: 'disabled' }).execute()
      })
      const result = await hook.deliveries.deliverPending(DELIVERY)
      expect(result).toMatchObject({ claimed: 2, delivered: 1, failed: 1 })
      expect(hook.sent).toHaveLength(1)
      expect((await hook.rows()).map((row) => row.lastError).toSorted()).toEqual([
        'endpoint_paused',
        null
      ])
    } finally {
      await runtime.close()
    }
  })

  test('a success between failures starts the failing run over', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUpWebhook(runtime, ['document.created'])
      await hook.created()
      await hook.created()
      const now = new Date()
      // Claimed together, failing long enough to pause; the first one succeeds.
      await runtime.database
        .updateTable('webhookEndpoint')
        .set({ failingSince: new Date(now.getTime() - WEBHOOK_FAILING_PAUSE_MS) })
        .execute()
      hook.answers.push(200, 500)
      await hook.deliveries.deliverPending({ ...DELIVERY, now })
      expect(await hook.state()).toEqual({ paused: null, failingSince: now })
    } finally {
      await runtime.close()
    }
  })

  test('an address changed mid-batch takes the rest, and the old one cannot pause it', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUpWebhook(runtime, ['document.created'])
      await hook.created()
      await hook.created()
      const moved = 'https://new.example.com/hook'
      hook.onSend.push(async () => {
        await runtime.database.updateTable('webhookEndpoint').set({ url: moved }).execute()
      })
      hook.answers.push(410, 200)
      await hook.deliveries.deliverPending(DELIVERY)
      expect(hook.sent.map((request) => request.url)).toEqual([hook.endpoint.url, moved])
      expect(hook.paused).toEqual([])
      expect((await hook.state()).paused).toBeNull()
    } finally {
      await runtime.close()
    }
  })

  test('a pause that fails to commit leaves the 410 delivery to send again', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUpWebhook(runtime, ['document.created'])
      await hook.created()
      hook.failPause = true
      hook.answers.push(410, 410)
      await expect(hook.deliveries.deliverPending(DELIVERY)).rejects.toThrow('No email today')
      expect((await hook.rows())[0]?.status).toBe('sending')
      expect((await hook.state()).paused).toBeNull()

      hook.failPause = false
      const later = new Date(Date.now() + 2 * DELIVERY.leaseDurationMs)
      await hook.deliveries.deliverPending({ ...DELIVERY, now: later })
      expect((await hook.state()).paused).toBe('gone')
    } finally {
      await runtime.close()
    }
  })

  test('an address changed mid-send leaves the old one’s failure behind', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUpWebhook(runtime, ['document.created'])
      await hook.created()
      const started = new Date(Date.now() - WEBHOOK_FAILING_PAUSE_MS)
      await runtime.database.updateTable('webhookEndpoint').set({ failingSince: started }).execute()
      hook.onSend.push(async () => {
        await hook.endpoints.update(alice.id, hook.workspaceId, hook.endpoint.id, {
          url: 'https://new.example.com/hook'
        })
      })
      hook.answers.push(500)
      await hook.deliveries.deliverPending(DELIVERY)
      expect(await hook.state()).toEqual({ paused: null, failingSince: null })
    } finally {
      await runtime.close()
    }
  })

  test('turning an endpoint off fails what waits for it', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUpWebhook(runtime, ['document.created'])
      await hook.created()
      const turn = (enabled: boolean) =>
        hook.endpoints.update(alice.id, hook.workspaceId, hook.endpoint.id, { enabled })
      await turn(false)
      await turn(true)
      expect(await hook.deliveries.deliverPending(DELIVERY)).toMatchObject({ claimed: 0 })
      expect((await hook.rows())[0]).toMatchObject({
        status: 'failed',
        lastError: 'endpoint_paused'
      })
    } finally {
      await runtime.close()
    }
  })

  test('turning an endpoint off takes back what a worker holds', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUpWebhook(runtime, ['document.created'])
      await hook.created()
      await hook.created()
      const turn = (enabled: boolean) =>
        hook.endpoints.update(alice.id, hook.workspaceId, hook.endpoint.id, { enabled })
      // While the first request is out, the endpoint goes off and on again; its failure comes
      // after, and the second delivery has not been sent yet.
      hook.onSend.push(async () => {
        await turn(false)
        await turn(true)
      })
      hook.answers.push(500)
      await hook.deliveries.deliverPending(DELIVERY)
      expect(hook.sent).toHaveLength(1)
      expect((await hook.rows()).map((row) => [row.status, row.lastError, row.claimId])).toEqual([
        ['failed', 'endpoint_paused', null],
        ['failed', 'endpoint_paused', null]
      ])
      expect(await hook.state()).toEqual({ paused: null, failingSince: null })
    } finally {
      await runtime.close()
    }
  })

  test('a 410 whose delivery another worker took over pauses nothing', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const hook = await setUpWebhook(runtime, ['document.created'])
      await hook.created()
      hook.onSend.push(async () => {
        await runtime.database
          .updateTable('webhookDelivery')
          .set({ claimId: crypto.randomUUID() })
          .execute()
      })
      hook.answers.push(410)
      await hook.deliveries.deliverPending(DELIVERY)
      expect(hook.paused).toEqual([])
      expect((await hook.state()).paused).toBeNull()
      expect((await hook.rows())[0]?.status).toBe('sending')
    } finally {
      await runtime.close()
    }
  })
})
