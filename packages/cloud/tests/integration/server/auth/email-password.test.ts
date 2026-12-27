import { describe, expect, test } from 'bun:test'

import { ignoredSecurityNotices } from '#cloud-tests/helpers/account-authentication'
import { createCloudTestDatabase } from '#cloud-tests/helpers/database'
import {
  createAuthenticationEmailService,
  createBetterAuthAdapter,
  createEnrollmentService,
  createTransactionalEmailService,
  parseCloudServerConfig,
  type AuthenticationEmailService
} from '#cloud/server'
import * as v from 'valibot'

const config = parseCloudServerConfig({
  deployment: 'self-hosted',
  publicURL: 'https://cloud.example.com',
  databaseURL: 'postgresql://test:test@localhost/test',
  authSecret: 'email-password-test-secret-at-least-32-characters',
  enrollmentMode: 'approval',
  emailPasswordEnabled: true,
  emailPasswordMinimumLength: 15,
  emailTransport: 'smtp',
  emailFrom: 'cloud@example.com',
  smtpHost: 'smtp.example.com',
  smtpPort: 465,
  smtpSecure: true,
  s3Endpoint: 'https://objects.example.com',
  s3Region: 'us-east-1',
  s3Bucket: 'openpencil',
  s3AccessKeyId: 'access-key',
  s3SecretAccessKey: 'secret-key'
})

/** The account emails a test watches; security notices go nowhere. */
type WatchedEmail = Pick<
  AuthenticationEmailService,
  'sendVerification' | 'sendPasswordReset' | 'sendPasswordChanged'
>

async function runtime(authenticationEmail?: WatchedEmail) {
  const databaseRuntime = await createCloudTestDatabase()
  const email = createTransactionalEmailService(databaseRuntime.database, {
    encryptionSecret: config.authSecret,
    from: config.emailFrom ?? ''
  })
  const enrollment = createEnrollmentService(databaseRuntime.database, {
    publicURL: config.publicURL,
    adminRecipients: [],
    email
  })
  const auth = createBetterAuthAdapter(config, databaseRuntime.database, enrollment, {
    email: authenticationEmail
      ? { ...ignoredSecurityNotices, ...authenticationEmail }
      : createAuthenticationEmailService(email, config.publicURL)
  })
  return { ...databaseRuntime, auth, enrollment }
}

function authRequest(path: string, body: object, headers: Record<string, string> = {}): Request {
  return new Request(new URL(`/api/auth${path}`, config.publicURL), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: config.publicURL, ...headers },
    body: JSON.stringify(body)
  })
}

async function ignoreAuthenticationEmail(): Promise<void> {
  await Promise.resolve()
}

function sessionHeaders(response: Response): Headers {
  const setCookie = response.headers.get('set-cookie')
  const cookie = setCookie?.split(';', 1)[0]
  if (!cookie) throw new Error('Authentication response did not set a session cookie')
  return new Headers({ Cookie: cookie })
}

describe('email and password authentication', () => {
  test('enrolls credential accounts only after email verification', async () => {
    let verificationURL = ''
    const app = await runtime({
      async sendVerification(input) {
        verificationURL = input.url
      },
      sendPasswordReset: ignoreAuthenticationEmail,
      sendPasswordChanged: ignoreAuthenticationEmail
    })
    try {
      const response = await app.auth.handler(
        authRequest('/sign-up/email', {
          name: 'Person',
          email: 'person@example.com',
          password: 'a sufficiently long password',
          callbackURL: 'https://cloud.example.com/auth/verify-email?state=verified'
        })
      )
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ token: null })
      expect(await app.enrollment.statusForEmail('person@example.com')).toBeNull()
      expect(
        await app.database
          .selectFrom('user')
          .select(['email', 'emailVerified'])
          .where('email', '=', 'person@example.com')
          .executeTakeFirstOrThrow()
      ).toEqual({ email: 'person@example.com', emailVerified: false })
      expect(verificationURL).toContain('/api/auth/verify-email?token=')
      expect(
        await app.database
          .selectFrom('transactionalEmail')
          .select(({ fn }) => fn.countAll<number>().as('count'))
          .executeTakeFirstOrThrow()
      ).toEqual({ count: 0 })

      const verification = await app.auth.handler(new Request(verificationURL))
      expect(verification.status).toBe(302)
      expect(await app.enrollment.statusForEmail('person@example.com')).toBe('pending')
    } finally {
      await app.close()
    }
  })

  test('keeps the nearest language Cloud writes in, and writes the first email in it', async () => {
    const verifications = new Map<string, string | null | undefined>()
    const app = await runtime({
      async sendVerification(input) {
        verifications.set(input.email, input.locale)
      },
      sendPasswordReset: ignoreAuthenticationEmail,
      sendPasswordChanged: ignoreAuthenticationEmail
    })
    try {
      const signUp = (email: string, locale: string | undefined, acceptLanguage?: string) =>
        app.auth.handler(
          authRequest(
            '/sign-up/email',
            { name: 'Person', email, password: 'a sufficiently long password', locale },
            acceptLanguage ? { 'Accept-Language': acceptLanguage } : {}
          )
        )
      expect((await signUp('portugal@example.com', 'pt-PT')).status).toBe(200)
      // Without one from the app, as with Google or Apple, the browser's language.
      expect((await signUp('browser@example.com', undefined, 'nl, ja;q=0.8')).status).toBe(200)
      // The app's language wins over the browser's even when Cloud doesn't write in it.
      expect((await signUp('klingon@example.com', 'tlh', 'de')).status).toBe(200)
      const accounts = await app.database
        .selectFrom('user')
        .select(['email', 'locale'])
        .orderBy('email')
        .execute()
      expect(accounts).toEqual([
        { email: 'browser@example.com', locale: 'ja' },
        { email: 'klingon@example.com', locale: null },
        { email: 'portugal@example.com', locale: 'pt-BR' }
      ])
      // The verification email, queued inside sign-up's transaction, gets it from the account.
      expect(Object.fromEntries(verifications)).toEqual({
        'browser@example.com': 'ja',
        'klingon@example.com': null,
        'portugal@example.com': 'pt-BR'
      })
    } finally {
      await app.close()
    }
  })

  test('signs in with a bearer token and turns away an unconfirmed email without mailing again', async () => {
    const verificationURLs: string[] = []
    const app = await runtime({
      async sendVerification(input) {
        verificationURLs.push(input.url)
      },
      sendPasswordReset: ignoreAuthenticationEmail,
      sendPasswordChanged: ignoreAuthenticationEmail
    })
    const credentials = { email: 'person@example.com', password: 'a sufficiently long password' }
    try {
      await app.auth.handler(authRequest('/sign-up/email', { ...credentials, name: 'Person' }))

      const unconfirmed = await app.auth.handler(authRequest('/sign-in/email', credentials))
      expect(unconfirmed.status).toBe(403)
      expect(await unconfirmed.json()).toMatchObject({ code: 'EMAIL_NOT_VERIFIED' })
      expect(verificationURLs).toHaveLength(1)

      await app.auth.handler(new Request(verificationURLs[0] ?? ''))
      const signedIn = await app.auth.handler(authRequest('/sign-in/email', credentials))
      const { token } = v.parse(v.object({ token: v.string() }), await signedIn.json())
      const session = await app.auth.handler(
        new Request(new URL('/api/auth/get-session', config.publicURL), {
          headers: { Authorization: `Bearer ${token}` }
        })
      )
      expect(await session.json()).toMatchObject({ user: { email: 'person@example.com' } })
    } finally {
      await app.close()
    }
  })

  test('revokes existing sessions and notifies after a password reset', async () => {
    let verificationURL = ''
    let resetToken = ''
    let passwordChanged = false
    const app = await runtime({
      async sendVerification(input) {
        verificationURL = input.url
      },
      async sendPasswordReset(input) {
        resetToken = input.token
      },
      async sendPasswordChanged() {
        passwordChanged = true
      }
    })
    try {
      await app.auth.handler(
        authRequest('/sign-up/email', {
          name: 'Reset Person',
          email: 'reset@example.com',
          password: 'the original long password',
          callbackURL: 'https://cloud.example.com/auth/verify-email?state=verified'
        })
      )
      await app.auth.handler(new Request(verificationURL))
      const signIn = await app.auth.handler(
        authRequest('/sign-in/email', {
          email: 'reset@example.com',
          password: 'the original long password'
        })
      )
      expect(signIn.status).toBe(200)
      const headers = sessionHeaders(signIn)
      expect(await app.auth.resolveIdentity(headers)).toMatchObject({
        email: 'reset@example.com'
      })

      const request = await app.auth.handler(
        authRequest('/request-password-reset', {
          email: 'reset@example.com',
          redirectTo: 'https://cloud.example.com/auth/reset-password'
        })
      )
      expect(request.status).toBe(200)
      expect(resetToken).not.toBe('')
      const reset = await app.auth.handler(
        authRequest('/reset-password', {
          token: resetToken,
          newPassword: 'the replacement long password'
        })
      )
      expect(reset.status).toBe(200)
      expect(passwordChanged).toBe(true)
      expect(await app.auth.resolveIdentity(headers)).toBeNull()

      const reusedToken = await app.auth.handler(
        authRequest('/reset-password', {
          token: resetToken,
          newPassword: 'another sufficiently long password'
        })
      )
      expect(reusedToken.status).toBe(400)
      expect(await reusedToken.json()).toMatchObject({ code: 'INVALID_TOKEN' })
      const newSignIn = await app.auth.handler(
        authRequest('/sign-in/email', {
          email: 'reset@example.com',
          password: 'the replacement long password'
        })
      )
      expect(newSignIn.status).toBe(200)
    } finally {
      await app.close()
    }
  })

  test('returns an indistinguishable sign-up response for an existing email', async () => {
    const app = await runtime({
      sendVerification: ignoreAuthenticationEmail,
      sendPasswordReset: ignoreAuthenticationEmail,
      sendPasswordChanged: ignoreAuthenticationEmail
    })
    try {
      const first = await app.auth.handler(
        authRequest('/sign-up/email', {
          name: 'Existing Person',
          email: 'existing@example.com',
          password: 'a sufficiently long password',
          callbackURL: 'https://cloud.example.com/auth/verify-email?state=verified'
        })
      )
      const duplicate = await app.auth.handler(
        authRequest('/sign-up/email', {
          name: 'Different Name',
          email: 'existing@example.com',
          password: 'another sufficiently long password',
          callbackURL: 'https://cloud.example.com/auth/verify-email?state=verified'
        })
      )
      expect(first.status).toBe(200)
      expect(duplicate.status).toBe(200)
      expect(await duplicate.json()).toMatchObject({
        token: null,
        user: { email: 'existing@example.com', emailVerified: false }
      })
    } finally {
      await app.close()
    }
  })

  test('returns the same credential error for unknown users and wrong passwords', async () => {
    const app = await runtime()
    try {
      const unknown = await app.auth.handler(
        authRequest('/sign-in/email', {
          email: 'unknown@example.com',
          password: 'a sufficiently long password'
        })
      )
      expect(unknown.status).toBe(401)
      expect(await unknown.json()).toMatchObject({ code: 'INVALID_EMAIL_OR_PASSWORD' })
    } finally {
      await app.close()
    }
  })

  test('sends no reset link to an account without a password, which would give it one', async () => {
    let resetSent = false
    const app = await runtime({
      sendVerification: ignoreAuthenticationEmail,
      async sendPasswordReset() {
        resetSent = true
      },
      sendPasswordChanged: ignoreAuthenticationEmail
    })
    try {
      const userId = crypto.randomUUID()
      await app.database
        .insertInto('user')
        .values({
          id: userId,
          name: 'Google Person',
          email: 'google@example.com',
          emailVerified: true
        })
        .execute()
      await app.database
        .insertInto('account')
        .values({
          id: crypto.randomUUID(),
          userId,
          providerId: 'google',
          accountId: crypto.randomUUID(),
          createdAt: new Date(),
          updatedAt: new Date()
        })
        .execute()
      const response = await app.auth.handler(
        authRequest('/request-password-reset', {
          email: 'google@example.com',
          redirectTo: 'https://cloud.example.com/auth/reset-password'
        })
      )
      // The same answer as for any address, so the form says nothing about the account.
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ status: true })
      expect(resetSent).toBe(false)
    } finally {
      await app.close()
    }
  })

  test('returns an opaque password-reset result for unknown users', async () => {
    const app = await runtime()
    try {
      const response = await app.auth.handler(
        authRequest('/request-password-reset', {
          email: 'unknown@example.com',
          redirectTo: 'https://cloud.example.com/auth/reset-password'
        })
      )
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ status: true })
      expect(
        await app.database
          .selectFrom('transactionalEmail')
          .select(({ fn }) => fn.countAll<number>().as('count'))
          .executeTakeFirstOrThrow()
      ).toEqual({ count: 0 })
    } finally {
      await app.close()
    }
  })
})
