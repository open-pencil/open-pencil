import { describe, expect, test } from 'bun:test'

import { cloudTestApp } from '#cloud-tests/helpers/app'
import { unusedAuthAdapter } from '#cloud-tests/helpers/auth'
import { cloudTestConfig } from '#cloud-tests/helpers/config'
import { outcome } from '#cloud-tests/helpers/contract'
import { responseJSON } from '#cloud-tests/helpers/response'
import { servicesTokenClaimsSchema, CLOUD_SERVICES_TOKEN_AUDIENCE } from '#cloud/contract'
import {
  CLOUD_FEATURE_KEYS,
  CloudConfigError,
  loadServicesSigningKey,
  StaticEntitlementSource,
  type CloudActor
} from '#cloud/server'
import { testClient } from 'hono/testing'
import {
  createLocalJWKSet,
  exportPKCS8,
  generateKeyPair,
  jwtVerify,
  type JSONWebKeySet
} from 'jose'
import * as v from 'valibot'

const member: CloudActor = { userId: 'member', email: 'member@example.com', name: 'Member' }
const stranger: CloudActor = { userId: 'stranger', email: 'stranger@example.com', name: 'S' }

const jwksSchema = v.custom<JSONWebKeySet>(
  (value) => v.is(v.object({ keys: v.array(v.object({ kid: v.string() })) }), value),
  'Expected a JWKS'
)

async function signingKeyPEM() {
  const { privateKey } = await generateKeyPair('ES256', { extractable: true })
  return exportPKCS8(privateKey)
}

async function testApp(options: {
  actor: CloudActor
  entitlements?: Record<string, boolean | number>
  services?: boolean
}) {
  const config = cloudTestConfig(
    options.services === false
      ? {}
      : {
          servicesEndpoint: 'https://services.example.com',
          servicesSigningKey: await signingKeyPEM()
        }
  )
  const { runtime, app, api } = await cloudTestApp({
    config,
    auth: unusedAuthAdapter,
    actor: options.actor,
    entitlementSource: new StaticEntitlementSource(options.entitlements ?? {}),
    servicesSigningKey: await loadServicesSigningKey(config)
  })
  const workspaceId = crypto.randomUUID()
  await runtime.database
    .insertInto('workspace')
    .values({
      id: workspaceId,
      name: 'W',
      slug: `w-${workspaceId}`,
      // Made by the member, owned by someone else since: credits follow the owner.
      createdBy: member.userId,
      ownerId: 'owner'
    })
    .execute()
  await runtime.database
    .insertInto('workspaceMember')
    .values({ workspaceId, userId: member.userId, role: 'editor' })
    .execute()
  const client = testClient(app)
  const requestToken = () => api.session.servicesToken({ body: { workspaceId } })
  return { client, workspaceId, requestToken }
}

describe('Service tokens', () => {
  test('a member of an entitled workspace gets a token the published keys verify', async () => {
    const context = await testApp({
      actor: member,
      entitlements: {
        [CLOUD_FEATURE_KEYS.cloudServices]: true,
        [CLOUD_FEATURE_KEYS.monthlyCreditAllowance]: 5000
      }
    })
    const { token, expiresAt } = await context.requestToken()

    const keys = await responseJSON(
      await context.client['.well-known']['jwks.json'].$get(),
      jwksSchema
    )
    const { payload, protectedHeader } = await jwtVerify(token, createLocalJWKSet(keys), {
      issuer: 'http://localhost:8787',
      audience: CLOUD_SERVICES_TOKEN_AUDIENCE
    })
    expect(protectedHeader.kid).toBe(keys.keys[0]?.kid)
    expect(v.parse(servicesTokenClaimsSchema, payload)).toMatchObject({
      sub: member.userId,
      workspaceId: context.workspaceId,
      // The credits are the workspace owner's, not the member's who asked.
      accountId: 'owner',
      monthlyCreditAllowance: 5000
    })
    expect(new Date(expiresAt).getTime()).toBe((payload.exp ?? 0) * 1000)
  })

  test('a workspace without the entitlement is refused, and one with no allowance gets null', async () => {
    const refused = await testApp({ actor: member })
    expect(await outcome(refused.requestToken())).toMatchObject({ status: 403 })
    const unlimited = await testApp({
      actor: member,
      entitlements: { [CLOUD_FEATURE_KEYS.cloudServices]: true }
    })
    const { token } = await unlimited.requestToken()
    const keys = await responseJSON(
      await unlimited.client['.well-known']['jwks.json'].$get(),
      jwksSchema
    )
    const { payload } = await jwtVerify(token, createLocalJWKSet(keys))
    expect(payload.monthlyCreditAllowance).toBeNull()
  })

  test('someone outside the workspace cannot tell it exists', async () => {
    const context = await testApp({
      actor: stranger,
      entitlements: { [CLOUD_FEATURE_KEYS.cloudServices]: true }
    })
    expect(await outcome(context.requestToken())).toMatchObject({ status: 404 })
  })

  test('a deployment without services publishes no keys and signs no tokens', async () => {
    const context = await testApp({
      actor: member,
      services: false,
      entitlements: { [CLOUD_FEATURE_KEYS.cloudServices]: true }
    })
    expect((await context.client['.well-known']['jwks.json'].$get()).status).toBe(404)
    expect(await outcome(context.requestToken())).toMatchObject({ status: 404 })
  })

  test('an app configured with a key it was not given refuses to start', async () => {
    const { appFor } = await cloudTestApp({ auth: unusedAuthAdapter })
    const config = cloudTestConfig({
      servicesEndpoint: 'https://services.example.com',
      servicesSigningKey: await signingKeyPEM()
    })
    expect(() => appFor(null, { config, auth: unusedAuthAdapter })).toThrow(CloudConfigError)
  })
})
