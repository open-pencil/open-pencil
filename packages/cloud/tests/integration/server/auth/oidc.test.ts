import { describe, expect, test } from 'bun:test'

import {
  accountAuthenticationConfig,
  accountAuthenticationRequest,
  createAccountAuthenticationFixture,
  createVerifiedCredentialAccount
} from '#cloud-tests/helpers/account-authentication'
import { responseJSON } from '#cloud-tests/helpers/response'
import type { CloudServerConfig } from '#cloud/server/config'
import { exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose'
import { encode } from 'js-base64'
import * as v from 'valibot'

const CLIENT_ID = 'openpencil-client'
const CLIENT_SECRET = 'openpencil-secret'
const BASIC = `Basic ${encode(`${CLIENT_ID}:${CLIENT_SECRET}`)}`
const PERSON = { sub: 'person-1', email: 'person@example.com', email_verified: true }
const signInSchema = v.object({ url: v.pipe(v.string(), v.url()) })

/** An OpenID Connect provider that signs in whoever `claims` says, without asking. */
async function startProvider() {
  const signing = await generateKeyPair('RS256')
  const stranger = await generateKeyPair('RS256')
  const state = {
    claims: { ...PERSON, name: 'Person' } as JWTPayload,
    nonce: '',
    discoveries: 0,
    available: true,
    /** Signs ID tokens with a key the provider does not publish. */
    forged: false,
    /** The one way the client may send its secret. */
    secretIn: 'header' as 'header' | 'body'
  }
  const server = Bun.serve({
    port: 0,
    routes: {
      '/.well-known/openid-configuration': (request) => {
        state.discoveries += 1
        if (!state.available) return new Response(null, { status: 503 })
        const issuer = new URL(request.url).origin
        return Response.json({
          issuer,
          authorization_endpoint: `${issuer}/authorize`,
          token_endpoint: `${issuer}/token`,
          jwks_uri: `${issuer}/jwks`,
          id_token_signing_alg_values_supported: ['RS256']
        })
      },
      '/jwks': async () =>
        Response.json({
          keys: [{ ...(await exportJWK(signing.publicKey)), kid: 'key', alg: 'RS256' }]
        }),
      '/token': async (request) => {
        const sent = {
          header: request.headers.get('authorization') === BASIC,
          body: new URLSearchParams(await request.text()).get('client_secret') === CLIENT_SECRET
        }
        const other = state.secretIn === 'header' ? 'body' : 'header'
        if (!sent[state.secretIn] || sent[other]) {
          return Response.json({ error: 'invalid_client' }, { status: 401 })
        }
        return Response.json({
          access_token: 'access-token',
          token_type: 'Bearer',
          expires_in: 600,
          id_token: await new SignJWT({ ...state.claims, nonce: state.nonce })
            .setProtectedHeader({ alg: 'RS256', kid: 'key' })
            .setIssuer(new URL(request.url).origin)
            .setAudience(CLIENT_ID)
            .setIssuedAt()
            .setExpirationTime('5m')
            .sign(state.forged ? stranger.privateKey : signing.privateKey)
        })
      }
    }
  })
  return { state, issuer: server.url.origin, stop: () => server.stop(true) }
}

async function createFixture(config: Partial<CloudServerConfig> = {}) {
  const provider = await startProvider()
  const fixture = await createAccountAuthenticationFixture({
    config: {
      ...accountAuthenticationConfig,
      oidcIssuer: provider.issuer,
      oidcClientId: CLIENT_ID,
      oidcClientSecret: CLIENT_SECRET,
      ...config
    }
  })

  const start = () =>
    fixture.app.fetch(
      accountAuthenticationRequest('/api/auth/sign-in/social', {
        provider: 'oidc',
        callbackURL: '/'
      })
    )

  /** Signs in as a browser would, and answers with where the callback sends it. */
  async function signIn() {
    const started = await start()
    expect(started.status).toBe(200)
    const authorization = new URL((await responseJSON(started, signInSchema)).url)
    provider.state.nonce = authorization.searchParams.get('nonce') ?? ''
    const callback = new URL('/api/auth/callback/oidc', accountAuthenticationConfig.publicURL)
    callback.searchParams.set('code', 'code')
    callback.searchParams.set('state', authorization.searchParams.get('state') ?? '')
    const cookies = started.headers.getSetCookie().map((cookie) => cookie.split(';', 1)[0])
    const response = await fixture.app.fetch(
      accountAuthenticationRequest(callback.href, undefined, cookies.join('; '))
    )
    expect(response.status).toBe(302)
    const location = new URL(
      response.headers.get('location') ?? '',
      accountAuthenticationConfig.publicURL
    )
    return { authorization, error: location.searchParams.get('error') }
  }

  const accounts = () =>
    fixture.database
      .selectFrom('account')
      .innerJoin('user', 'user.id', 'account.userId')
      .select(['user.id', 'user.email', 'user.name', 'account.providerId', 'account.accountId'])
      .where('account.providerId', '=', 'oidc')
      .execute()

  return {
    ...fixture,
    provider,
    start,
    signIn,
    accounts,
    async close() {
      await fixture.close()
      await provider.stop()
    }
  }
}

describe('sign-in through the deployment’s OpenID Connect provider', () => {
  test('makes an account, waiting for approval, from what the provider says', async () => {
    const fixture = await createFixture()
    try {
      const { authorization, error } = await fixture.signIn()
      expect(error).toBeNull()
      expect(authorization.origin).toBe(fixture.provider.issuer)
      expect(authorization.searchParams.get('scope')).toBe('openid profile email')
      expect(authorization.searchParams.get('code_challenge_method')).toBe('S256')
      expect(authorization.searchParams.get('redirect_uri')).toBe(
        'https://cloud.example.com/api/auth/callback/oidc'
      )
      expect(await fixture.accounts()).toMatchObject([
        { email: PERSON.email, name: 'Person', accountId: PERSON.sub }
      ])
      expect(
        await fixture.database
          .selectFrom('enrollment')
          .select(['emailNormalized', 'status'])
          .execute()
      ).toEqual([{ emailNormalized: PERSON.email, status: 'pending' }])
    } finally {
      await fixture.close()
    }
  })

  test('names someone whose provider sends no name', async () => {
    const fixture = await createFixture()
    try {
      fixture.provider.state.claims = { ...PERSON, preferred_username: 'person' }
      expect((await fixture.signIn()).error).toBeNull()
      expect(await fixture.accounts()).toMatchObject([{ name: 'person' }])
    } finally {
      await fixture.close()
    }
  })

  test('links to the account with the address only when the provider verified it', async () => {
    const fixture = await createFixture()
    try {
      const account = await createVerifiedCredentialAccount(fixture, {
        email: PERSON.email,
        name: 'Person',
        password: 'the original long password',
        approved: true
      })
      fixture.provider.state.claims = { ...PERSON, email_verified: false }
      expect((await fixture.signIn()).error).not.toBeNull()
      expect(await fixture.accounts()).toEqual([])

      fixture.provider.state.claims = PERSON
      expect((await fixture.signIn()).error).toBeNull()
      expect(await fixture.accounts()).toMatchObject([{ id: account.userId }])
    } finally {
      await fixture.close()
    }
  })

  test('makes no account under an address the provider has not verified', async () => {
    const fixture = await createFixture()
    try {
      fixture.provider.state.claims = { ...PERSON, email_verified: false }
      expect((await fixture.signIn()).error).toBe('email_not_verified')
      expect(await fixture.accounts()).toEqual([])
    } finally {
      await fixture.close()
    }
  })

  test('goes by the standard claim when another says the address is verified', async () => {
    const fixture = await createFixture()
    try {
      const conflicting = { ...PERSON, email_verified: false, emailVerified: true }
      fixture.provider.state.claims = conflicting
      expect((await fixture.signIn()).error).toBe('email_not_verified')

      await createVerifiedCredentialAccount(fixture, {
        email: PERSON.email,
        name: 'Person',
        password: 'the original long password',
        approved: true
      })
      expect((await fixture.signIn()).error).not.toBeNull()
      expect(await fixture.accounts()).toEqual([])
    } finally {
      await fixture.close()
    }
  })

  test('sends the client secret in the request body only where the config says so', async () => {
    const fixture = await createFixture({ oidcTokenEndpointAuthMethod: 'client_secret_post' })
    try {
      expect((await fixture.signIn()).error).not.toBeNull()
      fixture.provider.state.secretIn = 'body'
      expect((await fixture.signIn()).error).toBeNull()
    } finally {
      await fixture.close()
    }
  })

  test('refuses an ID token the provider did not sign', async () => {
    const fixture = await createFixture()
    try {
      fixture.provider.state.forged = true
      expect((await fixture.signIn()).error).not.toBeNull()
      expect(await fixture.accounts()).toEqual([])
    } finally {
      await fixture.close()
    }
  })

  test('reads the provider’s discovery for its first sign-in alone', async () => {
    const fixture = await createFixture()
    try {
      const { state } = fixture.provider
      await fixture.app.fetch(accountAuthenticationRequest('/api/auth/get-session'))
      expect(state.discoveries).toBe(0)

      // A provider that is down fails its own sign-ins, and works once it is back.
      state.available = false
      expect((await fixture.start()).status).toBe(404)
      state.available = true
      expect((await fixture.signIn()).error).toBeNull()
      expect((await fixture.signIn()).error).toBeNull()
      expect(state.discoveries).toBe(2)
    } finally {
      await fixture.close()
    }
  })
})
