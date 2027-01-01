import { describe, expect, test } from 'bun:test'

import { cloudTestApp } from '#cloud-tests/helpers/app'
import { unusedAuthAdapter } from '#cloud-tests/helpers/auth'
import { cloudTestConfig } from '#cloud-tests/helpers/config'
import { outcome } from '#cloud-tests/helpers/contract'
import { responseJSON } from '#cloud-tests/helpers/response'
import {
  billingTokenClaimsSchema,
  CLOUD_BILLING_TOKEN_AUDIENCE,
  CLOUD_SERVICES_TOKEN_AUDIENCE
} from '#cloud/contract'
import { loadServicesSigningKey, type CloudActor } from '#cloud/server'
import { testClient } from 'hono/testing'
import {
  createLocalJWKSet,
  exportPKCS8,
  generateKeyPair,
  jwtVerify,
  type JSONWebKeySet
} from 'jose'
import * as v from 'valibot'

const servicesConfig = {
  servicesEndpoint: 'https://services.example.com',
  internalServiceToken: 'service-token-with-at-least-32-characters'
}

const person: CloudActor = { userId: 'person', email: 'person@example.com', name: 'Person' }

const jwksSchema = v.custom<JSONWebKeySet>(
  (value) => v.is(v.object({ keys: v.array(v.object({ kid: v.string() })) }), value),
  'Expected a JWKS'
)

async function testApp(options: { billing: boolean }) {
  const { privateKey } = await generateKeyPair('ES256', { extractable: true })
  const config = cloudTestConfig({
    ...servicesConfig,
    servicesSigningKey: await exportPKCS8(privateKey),
    ...(options.billing && { billingEndpoint: 'https://billing.example.com' })
  })
  const { app, api } = await cloudTestApp({
    config,
    auth: unusedAuthAdapter,
    actor: person,
    servicesSigningKey: await loadServicesSigningKey(config)
  })
  const client = testClient(app)
  const requestToken = () => api.session.billingToken()
  return { app, client, requestToken }
}

describe('Billing tokens', () => {
  test('name the signed-in account, for billing only, under the published keys', async () => {
    const context = await testApp({ billing: true })
    const { token, expiresAt } = await context.requestToken()
    const keys = createLocalJWKSet(
      await responseJSON(await context.client['.well-known']['jwks.json'].$get(), jwksSchema)
    )
    const { payload } = await jwtVerify(token, keys, {
      issuer: 'http://localhost:8787',
      audience: CLOUD_BILLING_TOKEN_AUDIENCE
    })
    expect(v.parse(billingTokenClaimsSchema, payload)).toMatchObject({
      sub: person.userId,
      email: person.email
    })
    expect(new Date(expiresAt).getTime()).toBe((payload.exp ?? 0) * 1000)
    // A billing token is no services token, so it spends no credits.
    await expect(
      jwtVerify(token, keys, { audience: CLOUD_SERVICES_TOKEN_AUDIENCE })
    ).rejects.toThrow()
  })

  test('are not found where the deployment sells nothing', async () => {
    const context = await testApp({ billing: false })
    expect(await outcome(context.requestToken())).toMatchObject({ status: 404 })
  })
})
