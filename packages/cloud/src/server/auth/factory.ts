import { createEnrollmentService, type EnrollmentService } from '#cloud/admin/enrollment/service'
import {
  CLOUD_ACCESS_TOKEN_MAX_DAYS,
  CLOUD_ACCESS_TOKEN_NAME_MAX_LENGTH,
  CLOUD_ACCESS_TOKEN_PREFIX
} from '#cloud/contract'
import { createTermsService } from '#cloud/server/account/terms'
import type { CloudServerConfig } from '#cloud/server/config'
import type { CloudDatabase } from '#cloud/server/db'
import {
  bearerAppToken,
  bearerViewTicket,
  closedOAuthPaths,
  cloudOAuthAuthentication,
  cloudOAuthProviderOptions,
  providerRequest,
  resolveAppAccessToken,
  resolveViewTicket
} from '#cloud/server/oauth'
import { createUserPictures, providerPictures } from '#cloud/server/pictures'
import { apiKey } from '@better-auth/api-key'
import { oauthProvider, type ClientMetadataResourceFetch } from '@better-auth/oauth-provider'
import { passkey } from '@better-auth/passkey'
import { APIError, betterAuth } from 'better-auth'
import { getMigrations } from 'better-auth/db/migration'
import {
  admin,
  bearer,
  captcha,
  deviceAuthorization,
  haveIBeenPwned,
  twoFactor
} from 'better-auth/plugins'
import type { Kysely } from 'kysely'

import {
  accessTokenAccess,
  accessTokenMethods,
  accessTokenScopes,
  bearerAccessToken,
  deploymentRole,
  tokenActor
} from './access-tokens'
import { accountActivity, createSignInActivity } from './activity'
import type { CloudAuthAdapter } from './adapter'
import type { AuthenticationEmailService } from './email'
import { AUTH_BASE_PATH, CORE_AUTH_PATHS, authRequestPath } from './endpoints'
import { enrollmentOptions } from './enrollment'
import { betterAuthLogger } from './logger'
import { removeSignInMethod, signInMethodHooks, signInProviders } from './methods'
import { createMFAAssuranceService, createProofRecorder, verifySecondFactor } from './mfa-assurance'
import { passwordOptions } from './passwords'
import { authRateLimit } from './rate-limit'
import { APPLE_AUDIENCE, socialProviders, TRUSTED_SOCIAL_PROVIDERS } from './social-providers'

const BETTER_AUTH_SCHEMA_VERSION = '1.7.7+mfa.1'
const ACCOUNT_SECURITY_FRESH_AGE_SECONDS = 10 * 60

export type CloudAuthRuntimeOptions = {
  email?: AuthenticationEmailService
  runInBackground?: (promise: Promise<unknown>) => void
  /**
   * Whether Better Auth checks the database schema when it starts, off unless asked for. The check
   * runs in the background and nothing waits for it, so an adapter made briefly, as for one
   * request, for migrating, or in a test, would leave it querying a database being closed;
   * `migrateCloudDatabase` has already checked the recorded version. A server's long-lived
   * adapter turns it on.
   */
  validateSchema?: boolean
  /** How the runtime fetches apps' client metadata documents safely (`cloudClientDiscovery`). */
  fetchClientMetadata?: ClientMetadataResourceFetch
}

export function createBetterAuthAdapter(
  config: CloudServerConfig,
  database: Kysely<CloudDatabase>,
  enrollment: EnrollmentService = createEnrollmentService(database),
  runtime: CloudAuthRuntimeOptions = {}
): CloudAuthAdapter {
  const authenticationEmail = runtime.email
  const assurance = createMFAAssuranceService(database, config)
  const terms = createTermsService(database, config)
  const activity = createSignInActivity(database, authenticationEmail)
  // A new address is confirmed through a link sent to it, so changing one needs email delivery.
  const emailChangeAvailable = Boolean(config.emailPasswordEnabled && authenticationEmail)
  const providers = signInProviders(config)
  // The plugins are built first, so the options below name their endpoints by the paths they declare.
  const twoStep = twoFactor({
    issuer: 'OpenPencil Cloud',
    trustDeviceMaxAge: config.mfaTrustedDeviceDays * 24 * 60 * 60,
    allowPasswordless: true,
    totpOptions: { disable: !config.totpEnabled, allowPasswordless: true },
    backupCodeOptions: {
      disable: !config.totpEnabled || !config.recoveryCodesEnabled,
      storeBackupCodes: 'encrypted'
    }
  })
  const passkeys = passkey({
    rpID: new URL(config.publicURL).hostname,
    rpName: config.passkeyRPName,
    origin: new URL(config.publicURL).origin,
    // Kysely reads `credential_id` back as `credentialId`, never the plugin's `credentialID`.
    schema: { passkey: { fields: { credentialID: 'credentialId' } } }
  })
  const devices = deviceAuthorization({
    verificationUri: new URL('/auth/device', config.publicURL).href,
    validateClient: (clientId) => clientId.startsWith('openpencil-desktop:')
  })
  const administration = admin()
  // Personal access tokens. Cloud reads them itself (`resolveAccessToken`), for the document API
  // alone, so they never become sessions; Cloud's own limiters count their requests.
  const accessTokens = apiKey({
    defaultPrefix: CLOUD_ACCESS_TOKEN_PREFIX,
    requireName: true,
    maximumNameLength: CLOUD_ACCESS_TOKEN_NAME_MAX_LENGTH,
    startingCharactersConfig: { charactersLength: CLOUD_ACCESS_TOKEN_PREFIX.length + 4 },
    keyExpiration: { minExpiresIn: 1, maxExpiresIn: CLOUD_ACCESS_TOKEN_MAX_DAYS },
    rateLimit: { enabled: false },
    enableSessionForAPIKeys: false
  })
  // Apps connected through OAuth, where the deployment accepts them (`[oauth]`).
  const appProvider = config.oauthEnabled
    ? oauthProvider(cloudOAuthProviderOptions(config, database, runtime.fetchClientMetadata))
    : undefined
  const joining = enrollmentOptions(
    config,
    database,
    enrollment,
    authenticationEmail,
    emailChangeAvailable
  )
  const auth = betterAuth({
    appName: 'OpenPencil Cloud',
    logger: betterAuthLogger,
    baseURL: config.publicURL,
    basePath: AUTH_BASE_PATH,
    // Clients never reach Better Auth's administration, which `/api/admin` replaces with its own
    // checks, nor the endpoints Cloud's account routes manage; the server still calls them itself.
    disabledPaths: [
      ...Object.values(administration.endpoints).map((endpoint) => endpoint.path),
      // Tokens are made, listed, and revoked through `/api/account/tokens`, with a fresh session.
      ...Object.values(accessTokens.endpoints).map((endpoint) => endpoint.path),
      passkeys.endpoints.deletePasskey.path,
      twoStep.endpoints.disableTwoFactor.path,
      // Accounts are deleted through `/api/account/delete`, closed to accounts awaiting approval.
      CORE_AUTH_PATHS.deleteUser,
      CORE_AUTH_PATHS.deleteUserCallback,
      // Linking and unlinking go through `/api/account/authentication`, with a fresh session.
      CORE_AUTH_PATHS.linkSocialAccount,
      CORE_AUTH_PATHS.unlinkAccount,
      ...(appProvider ? closedOAuthPaths(appProvider) : [])
    ],
    secret: config.authSecret,
    database: {
      db: database,
      type: 'postgres',
      casing: 'camel',
      transaction: true
    },
    account: {
      accountLinking: {
        enabled: true,
        disableImplicitLinking: false,
        trustedProviders: TRUSTED_SOCIAL_PROVIDERS,
        allowDifferentEmails: false,
        allowUnlinkingAll: false,
        requireLocalEmailVerified: true
      }
    },
    session: { freshAge: ACCOUNT_SECURITY_FRESH_AGE_SECONDS },
    advanced: {
      database: { generateId: 'uuid', validateSchema: runtime.validateSchema ?? false },
      ipAddress: {
        ipAddressHeaders: config.authTrustedIPHeaders,
        trustedProxies: config.authTrustedProxies
      },
      ...(runtime.runInBackground ? { backgroundTasks: { handler: runtime.runInBackground } } : {})
    },
    rateLimit: authRateLimit(devices.endpoints),
    emailAndPassword: passwordOptions(config, authenticationEmail),
    ...joining,
    plugins: [
      ...(config.captchaProvider && config.captchaSecretKey
        ? [
            captcha({
              provider: config.captchaProvider,
              secretKey: config.captchaSecretKey,
              allowedHostnames: config.captchaAllowedHostnames,
              endpoints: [
                CORE_AUTH_PATHS.signUpEmail,
                CORE_AUTH_PATHS.signInEmail,
                CORE_AUTH_PATHS.requestPasswordReset
              ]
            })
          ]
        : []),
      ...(config.compromisedPasswordCheck ? [haveIBeenPwned()] : []),
      twoStep,
      passkeys,
      administration,
      // Device authorization returns opaque database session tokens, not signed cookies.
      bearer(),
      devices,
      // After two-step sign-in's own hooks, so a sign-in waiting for its second step is skipped.
      accountActivity(
        activity,
        { twoStep: twoStep.endpoints, passkeys: passkeys.endpoints, devices: devices.endpoints },
        (user) => notifyTwoStep(user, 'passkey-added')
      ),
      providerPictures(createUserPictures(database, { publicURL: config.publicURL })),
      accessTokens,
      ...(appProvider ? [appProvider] : [])
    ],
    socialProviders: socialProviders(config),
    databaseHooks: { ...joining.databaseHooks, ...signInMethodHooks },
    trustedOrigins: [
      config.publicURL,
      ...config.trustedOrigins,
      ...(config.appleClientId ? [APPLE_AUDIENCE] : [])
    ]
  })

  /** The signed-in person, and the session they are signed in with. */
  async function signedIn(headers: Headers) {
    const session = await auth.api.getSession({ headers })
    if (!session) return null
    return {
      identity: {
        userId: session.user.id,
        email: session.user.email,
        name: session.user.name,
        image: session.user.image ?? null,
        deploymentRole: deploymentRole(session.user)
      },
      sessionId: session.session.id,
      twoFactorEnabled: 'twoFactorEnabled' in session.user && session.user.twoFactorEnabled === true
    }
  }

  const resolveIdentity = async (headers: Headers) => (await signedIn(headers))?.identity ?? null

  async function twoStepConfirmed(headers: Headers): Promise<boolean> {
    const signed = await signedIn(headers)
    if (!signed) return false
    return assurance.confirmed({
      sessionId: signed.sessionId,
      userId: signed.identity.userId,
      twoFactorEnabled: signed.twoFactorEnabled
    })
  }

  /** The signed-in person, read past the cookie cache, for changes about their own account. */
  const currentSession = (headers: Headers) =>
    auth.api.getSession({ headers, query: { disableCookieCache: true } })

  /** The current session when it signed in recently enough to change how the account is reached. */
  async function freshSession(headers: Headers) {
    const session = await currentSession(headers)
    const createdAt = session?.session.createdAt
    if (
      !session ||
      !createdAt ||
      Date.now() - new Date(createdAt).getTime() >= ACCOUNT_SECURITY_FRESH_AGE_SECONDS * 1000
    ) {
      throw APIError.from('FORBIDDEN', {
        code: 'SESSION_NOT_FRESH',
        message: 'Session is not fresh'
      })
    }
    return session
  }

  async function notifyTwoStep(
    user: { id: string; email: string; name: string },
    change: Parameters<AuthenticationEmailService['sendTwoStepChanged']>[0]['change']
  ): Promise<void> {
    await authenticationEmail?.sendTwoStepChanged({
      email: user.email,
      name: user.name,
      userId: user.id,
      change
    })
  }

  /**
   * The signed-in person while their account may use the server: not while it awaits approval, nor
   * before it accepted the deployment's current terms when those are required.
   */
  async function resolveSession(headers: Headers) {
    const identity = await resolveAccountSession(headers)
    if (!identity || !(await terms.hasAccepted(identity.userId))) return null
    return identity
  }

  /**
   * The signed-in person while their account is approved and their session proved its second step,
   * before or after accepting the terms.
   */
  async function resolveAccountSession(headers: Headers) {
    const signed = await signedIn(headers)
    if (!signed) return null
    const { identity } = signed
    if (config.enrollmentMode === 'approval' && !(await enrollment.isApproved(identity.email))) {
      return null
    }
    const confirmed = await assurance.confirmed({
      sessionId: signed.sessionId,
      userId: identity.userId,
      twoFactorEnabled: signed.twoFactorEnabled
    })
    return confirmed ? identity : null
  }

  const tokenContext = { database, config, enrollment, terms }
  /** The account a personal access token in `Authorization: Bearer` stands for. */
  async function resolveAccessToken(headers: Headers) {
    const key = bearerAccessToken(headers)
    const verified = key ? await auth.api.verifyApiKey({ body: { key } }) : null
    if (!verified?.valid || !verified.key) return null
    const scopes = accessTokenScopes(accessTokenAccess(verified.key.permissions))
    return tokenActor(tokenContext, verified.key.referenceId, 'token', { scopes })
  }
  /** The account, app, and workspace an app's access token in `Authorization: Bearer` stands for. */
  async function resolveAppToken(headers: Headers) {
    const ticket = appProvider ? bearerViewTicket(headers) : null
    if (ticket) {
      const view = await resolveViewTicket(database, config.authSecret, ticket)
      if (!view) return null
      // A ticket reads one document, whatever the app's own scopes.
      return tokenActor(tokenContext, view.userId, 'view', {
        scopes: ['documents:read'],
        grant: view.grant
      })
    }
    const token = appProvider ? bearerAppToken(headers) : null
    const grant = token ? await resolveAppAccessToken(database, config.publicURL, token) : null
    if (!grant) return null
    const { userId, ...access } = grant
    return tokenActor(tokenContext, userId, 'app', access)
  }
  const authorizationRequest = appProvider
    ? providerRequest(appProvider.endpoints, authRequestPath, resolveSession)
    : async (request: Request) => request

  /**
   * The endpoints that read or change an account, which only an account that may use the server
   * reaches; one awaiting approval still signs in and out. Better Auth checks the session inside
   * most of these endpoints rather than declaring it, so they are listed by their own objects.
   */
  const activeAccountPaths = new Set(
    [
      // The desktop session it grants counts as two-step proved; only a proved session may grant one.
      auth.api.deviceApprove,
      auth.api.deviceDeny,
      auth.api.generatePasskeyRegistrationOptions,
      auth.api.listPasskeys,
      auth.api.updatePasskey,
      auth.api.verifyPasskeyRegistration,
      auth.api.enableTwoFactor,
      auth.api.generateBackupCodes,
      auth.api.getTOTPURI,
      auth.api.accountInfo,
      auth.api.changeEmail,
      auth.api.changePassword,
      auth.api.deleteUser,
      auth.api.getAccessToken,
      auth.api.linkSocialAccount,
      auth.api.listUserAccounts,
      auth.api.listSessions,
      auth.api.refreshToken,
      auth.api.revokeOtherSessions,
      auth.api.revokeSession,
      auth.api.revokeSessions,
      auth.api.unlinkAccount
    ].map((endpoint) => authRequestPath(endpoint.path))
  )
  const recordProof = createProofRecorder(database, assurance, {
    totp: authRequestPath(twoStep.endpoints.verifyTOTP.path),
    recoveryCode: authRequestPath(twoStep.endpoints.verifyBackupCode.path),
    passkeySignIn: authRequestPath(passkeys.endpoints.verifyPasskeyAuthentication.path),
    passkeyRegistration: authRequestPath(passkeys.endpoints.verifyPasskeyRegistration.path),
    deviceToken: authRequestPath(devices.endpoints.deviceToken.path)
  })

  return {
    handler: async (request) => {
      const path = new URL(request.url).pathname
      if (activeAccountPaths.has(path) && !(await resolveSession(request.headers))) {
        return Response.json({ error: { code: 'unauthorized' } }, { status: 401 })
      }
      const response = await auth.handler(await authorizationRequest(request))
      if (response.ok) await recordProof(path, response, () => currentSession(request.headers))
      return response
    },
    resolveIdentity,
    resolveSession,
    resolveAccountSession,
    twoStepConfirmed,
    resolveAccessToken,
    resolveAppToken,
    oauth: appProvider && cloudOAuthAuthentication(auth.api),
    ...accessTokenMethods({
      list: (headers) => auth.api.listApiKeys({ headers }),
      create: (body) => auth.api.createApiKey({ body }),
      remove: (headers, keyId) => auth.api.deleteApiKey({ headers, body: { keyId } }),
      fresh: freshSession,
      current: currentSession
    }),
    async listAuthenticationMethods(headers) {
      const accounts = await auth.api.listUserAccounts({ headers })
      return accounts.map((account) => ({
        id: account.id,
        providerId: account.providerId,
        createdAt: account.createdAt
      }))
    },
    async changePassword(headers, input) {
      const session = authenticationEmail ? await auth.api.getSession({ headers }) : null
      await auth.api.changePassword({
        headers,
        body: { ...input, revokeOtherSessions: false }
      })
      await auth.api.revokeOtherSessions({ headers })
      if (authenticationEmail && session) {
        await authenticationEmail.sendPasswordChanged({
          email: session.user.email,
          name: session.user.name,
          userId: session.user.id,
          url: config.publicURL
        })
      }
    },
    async startSocialLink(headers, input) {
      await freshSession(headers)
      const body = { ...input, errorCallbackURL: input.callbackURL, disableRedirect: true }
      const link = await auth.api.linkSocialAccount({ headers, body, returnHeaders: true })
      return { url: link.response.url, headers: link.headers }
    },
    async unlinkAuthenticationMethod(headers, methodId) {
      const session = await freshSession(headers)
      await removeSignInMethod(database, { userId: session.user.id, methodId, providers })
    },
    async deleteAccount(headers, password) {
      const { headers: answer } = await auth.api.deleteUser({
        headers,
        body: password ? { password } : {},
        returnHeaders: true
      })
      return answer
    },
    async banUser(headers, userId, reason) {
      await auth.api.banUser({ headers, body: { userId, banReason: reason } })
    },
    async unbanUser(headers, userId) {
      await auth.api.unbanUser({ headers, body: { userId } })
    },
    async revokeUserSessions(headers, userId) {
      await auth.api.revokeUserSessions({ headers, body: { userId } })
    },
    async setRole(headers, userId, role) {
      await auth.api.setRole({ headers, body: { userId, role } })
    },
    async mfaStatus(headers) {
      const session = await auth.api.getSession({ headers, query: { disableCookieCache: true } })
      if (!session) return null
      const passkeys = await auth.api.listPasskeys({ headers })
      return assurance.status({
        sessionId: session.session.id,
        userId: session.user.id,
        deploymentRole: deploymentRole(session.user),
        twoFactorEnabled:
          'twoFactorEnabled' in session.user && session.user.twoFactorEnabled === true,
        passkeyCount: passkeys.length
      })
    },
    async enableTOTP(headers, password) {
      const response = await auth.api.enableTwoFactor({
        headers,
        body: { password, method: 'totp' }
      })
      if (response.method !== 'totp') throw new Error('TOTP setup was unavailable')
      return { totpURI: response.totpURI, backupCodes: response.backupCodes }
    },
    async verifyTOTP(headers, code) {
      const before = await currentSession(headers)
      const response = await verifySecondFactor(
        auth,
        config,
        database,
        assurance,
        headers,
        code,
        'totp',
        twoStep.endpoints.verifyTOTP,
        before ? { id: before.session.id, userId: before.user.id } : null
      )
      // The first code from a new authenticator is what turns it on.
      if (before && !('twoFactorEnabled' in before.user && before.user.twoFactorEnabled === true)) {
        await notifyTwoStep(before.user, 'authenticator-on')
      }
      return response
    },
    async verifyRecoveryCode(headers, code) {
      const current = await currentSession(headers)
      return verifySecondFactor(
        auth,
        config,
        database,
        assurance,
        headers,
        code,
        'recovery-code',
        twoStep.endpoints.verifyBackupCode,
        current ? { id: current.session.id, userId: current.user.id } : null
      )
    },
    async generateRecoveryCodes(headers, password) {
      return (await auth.api.generateBackupCodes({ headers, body: { password } })).backupCodes
    },
    async disableTOTP(headers, password) {
      await auth.api.disableTwoFactor({ headers, body: { password } })
      const session = await currentSession(headers)
      if (session) await notifyTwoStep(session.user, 'authenticator-off')
    },
    async listPasskeys(headers) {
      return (await auth.api.listPasskeys({ headers })).map((item) => ({
        id: item.id,
        name: item.name,
        createdAt: item.createdAt
      }))
    },
    async deletePasskey(headers, id) {
      await auth.api.deletePasskey({ headers, body: { id } })
      const session = await currentSession(headers)
      if (session) await notifyTwoStep(session.user, 'passkey-removed')
    },
    emailChangeAvailable,
    async profile(headers) {
      const session = await currentSession(headers)
      if (!session) return null
      return {
        id: session.user.id,
        name: session.user.name,
        email: session.user.email,
        image: session.user.image ?? null,
        createdAt: new Date(session.user.createdAt)
      }
    },
    async updateProfile(headers, input) {
      await auth.api.updateUser({ headers, body: { name: input.name } })
    },
    async setLocale(headers, locale) {
      await auth.api.updateUser({ headers, body: { locale } })
    },
    async changeEmail(headers, input) {
      const session = await freshSession(headers)
      if (session.user.email === input.newEmail) {
        throw APIError.from('BAD_REQUEST', {
          code: 'EMAIL_UNCHANGED',
          message: 'Email is the same'
        })
      }
      await auth.api.changeEmail({ headers, body: input })
      await authenticationEmail?.sendEmailChangeRequested({
        email: session.user.email,
        name: session.user.name,
        userId: session.user.id,
        newEmail: input.newEmail
      })
    },
    async sessions(headers) {
      const session = await currentSession(headers)
      if (!session) return null
      return activity.sessions(session.user.id, session.session.id)
    },
    async revokeSession(headers, sessionId) {
      const session = await currentSession(headers)
      if (!session) throw APIError.fromStatus('UNAUTHORIZED')
      if (session.session.id === sessionId) {
        throw APIError.from('BAD_REQUEST', {
          code: 'CURRENT_SESSION',
          message: 'Sign out to end this session'
        })
      }
      const target = await database
        .selectFrom('session')
        .select('token')
        .where('id', '=', sessionId)
        .where('userId', '=', session.user.id)
        .executeTakeFirst()
      if (target) await auth.api.revokeSession({ headers, body: { token: target.token } })
    },
    async revokeOtherSessions(headers) {
      await auth.api.revokeOtherSessions({ headers })
    },
    async signIns(headers) {
      const session = await currentSession(headers)
      return session ? activity.signIns(session.user.id) : null
    },
    schemaVersion: BETTER_AUTH_SCHEMA_VERSION,
    async migrate() {
      // Token and OAuth tables are Cloud's migrations `009_access_tokens` and `019_oauth`.
      const migrations = await getMigrations({
        ...auth.options,
        plugins: auth.options.plugins.filter(
          (plugin) => plugin.id !== accessTokens.id && plugin.id !== appProvider?.id
        )
      })
      await migrations.runMigrations()
    }
  }
}
