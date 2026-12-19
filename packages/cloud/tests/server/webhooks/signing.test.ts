import { describe, expect, test } from 'bun:test'

import { WEBHOOK_SECRET_PREFIX } from '#cloud/contract'
import { createWebhookSecret, signWebhook } from '#cloud/server/webhooks/signing'
import { toUint8Array } from 'js-base64'

// The example the Standard Webhooks reference libraries verify against.
const EXAMPLE = {
  secret: 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw',
  id: 'msg_p5jXN8AQM9LWM0D4loKWxJek',
  timestamp: 1614265330,
  body: '{"test": 2432232314}',
  signature: 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE='
}

describe('webhook signing', () => {
  test('signs as the Standard Webhooks reference libraries verify', () => {
    expect(signWebhook(EXAMPLE, [EXAMPLE.secret])).toBe(EXAMPLE.signature)
  })

  test('signs with every secret a rotation keeps, separated by spaces', () => {
    const next = createWebhookSecret()
    const header = signWebhook(EXAMPLE, [next, EXAMPLE.secret]).split(' ')
    expect(header).toHaveLength(2)
    expect(header[1]).toBe(EXAMPLE.signature)
  })

  test('makes secrets of 32 random bytes, which never repeat', () => {
    const secret = createWebhookSecret()
    expect(secret.startsWith(WEBHOOK_SECRET_PREFIX)).toBe(true)
    expect(toUint8Array(secret.slice(WEBHOOK_SECRET_PREFIX.length))).toHaveLength(32)
    expect(createWebhookSecret()).not.toBe(secret)
  })
})
