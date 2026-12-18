import type {
  CloudAccessToken,
  CloudAccessTokenCreate,
  CloudAccountSession,
  CloudSignIn,
  CloudSocialProvider
} from '#cloud/contract'
import type { CloudActor } from '#cloud/server/auth/session'
import type { OAuthProviderSteps } from '#cloud/server/oauth/service'

import type { ProxyIdentity } from './proxy-sso'

export type CloudMFAStatus = {
  required: boolean
  enabled: boolean
  /** Whether an authenticator app is set up, apart from any passkeys. */
  totpEnabled: boolean
  assured: boolean
  totpAvailable: boolean
  passkeysAvailable: boolean
  recoveryCodesAvailable: boolean
}

export type CloudIdentity = {
  userId: string
  email: string
  name: string
  image?: string | null
  deploymentRole?: 'user' | 'admin'
}

export type CloudAccountProfile = {
  id: string
  name: string
  email: string
  image: string | null
  createdAt: Date
}

export type CloudAuthenticationMethodRecord = {
  id: string
  providerId: string
  createdAt: Date
}

/**
 * Where a link sends the browser, and the cookies that let the provider's callback match it to this
 * request: the browser has to keep them, or the callback refuses the link.
 */
export type SocialLinkStart = { url: string; headers: Headers }

/** What Cloud's approval routes need from the OAuth provider inside Better Auth. */
export type CloudOAuthAuthentication = {
  steps: OAuthProviderSteps
  /** The authorization server's metadata (RFC 8414). */
  serverMetadata: () => Promise<unknown>
}

export interface CloudAuthAdapter {
  signInFromProxy?(headers: Headers, identity: ProxyIdentity): Promise<Response>
  handler(request: Request): Promise<Response>
  resolveIdentity(headers: Headers): Promise<CloudIdentity | null>
  resolveSession(headers: Headers): Promise<CloudActor | null>
  /**
   * The signed-in person while their account is approved, whether or not it accepted the current
   * terms: enough to leave, by downloading its documents and deleting the account.
   */
  resolveAccountSession(headers: Headers): Promise<CloudActor | null>
  /**
   * Whether the signed-in session proved its account's second step, or the account has none.
   * Neither resolver above accepts a session that has not: signing in through a linked account
   * such as Google never asks for it.
   */
  twoStepConfirmed(headers: Headers): Promise<boolean>
  /**
   * The account a personal access token stands for, from `Authorization: Bearer`, once it is held
   * to what a session would be. Only the document API reads tokens.
   */
  resolveAccessToken(headers: Headers): Promise<CloudActor | null>
  /**
   * The account, app, and workspace an app's OAuth access token stands for, held like a personal
   * access token to what a session would be; null where the server accepts no apps.
   */
  resolveAppToken(headers: Headers): Promise<CloudActor | null>
  /** The OAuth provider's side of connecting apps, where the server accepts them. */
  oauth?: CloudOAuthAuthentication
  listAccessTokens(headers: Headers): Promise<CloudAccessToken[] | null>
  /** Makes a token for the signed-in account; answers the whole token, shown this once. */
  createAccessToken(
    headers: Headers,
    input: CloudAccessTokenCreate
  ): Promise<{ token: string; accessToken: CloudAccessToken }>
  revokeAccessToken(headers: Headers, id: string): Promise<void>
  listAuthenticationMethods(headers: Headers): Promise<CloudAuthenticationMethodRecord[]>
  changePassword(
    headers: Headers,
    input: { currentPassword: string; newPassword: string }
  ): Promise<void>
  startSocialLink(
    headers: Headers,
    input: { provider: CloudSocialProvider; callbackURL: string }
  ): Promise<SocialLinkStart>
  unlinkAuthenticationMethod(headers: Headers, methodId: string): Promise<void>
  banUser(headers: Headers, userId: string, reason?: string): Promise<void>
  unbanUser(headers: Headers, userId: string): Promise<void>
  revokeUserSessions(headers: Headers, userId: string): Promise<void>
  setRole(headers: Headers, userId: string, role: 'user' | 'admin'): Promise<void>
  mfaStatus(headers: Headers): Promise<CloudMFAStatus | null>
  enableTOTP(
    headers: Headers,
    password?: string
  ): Promise<{ totpURI: string; backupCodes: string[] }>
  verifyTOTP(headers: Headers, code: string): Promise<Response | undefined>
  verifyRecoveryCode(headers: Headers, code: string): Promise<Response | undefined>
  generateRecoveryCodes(headers: Headers, password?: string): Promise<string[]>
  disableTOTP(headers: Headers, password?: string): Promise<void>
  listPasskeys(headers: Headers): Promise<Array<{ id: string; name?: string; createdAt: Date }>>
  deletePasskey(headers: Headers, id: string): Promise<void>
  /** Whether the server can confirm a new email address, which changing one needs. */
  emailChangeAvailable: boolean
  profile(headers: Headers): Promise<CloudAccountProfile | null>
  updateProfile(headers: Headers, input: { name: string }): Promise<void>
  /** The language Cloud writes to the account in, as the app says it uses. */
  /** Takes the app's language tag; the server keeps the nearest language it writes in. */
  setLocale(headers: Headers, locale: string): Promise<void>
  /** Sends the confirmation to the new address and tells the old one which address it is. */
  changeEmail(headers: Headers, input: { newEmail: string; callbackURL: string }): Promise<void>
  sessions(headers: Headers): Promise<CloudAccountSession[] | null>
  /** Ends one of the person's other sessions; their current one ends by signing out. */
  revokeSession(headers: Headers, sessionId: string): Promise<void>
  revokeOtherSessions(headers: Headers): Promise<void>
  signIns(headers: Headers): Promise<CloudSignIn[] | null>
  /**
   * Deletes the signed-in account through Better Auth, after Cloud removes what it keeps about
   * it; a session that signed in a while ago gives its password. Answers the headers that clear the
   * session cookie.
   */
  deleteAccount(headers: Headers, password?: string): Promise<Headers>
  migrate: () => Promise<void>
  schemaVersion: string
}
