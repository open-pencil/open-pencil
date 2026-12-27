import type { CloudServerConfig } from '#cloud/server/config'
import type { CloudDatabase } from '#cloud/server/db'
import type { BetterAuthOptions } from 'better-auth'
import type { Kysely } from 'kysely'

import type { AuthenticationEmailService } from './email'

/**
 * Signing in with an email and password, when the deployment allows it: a verified address, the
 * configured password lengths, and mail about resets when the deployment sends email.
 */
export function passwordOptions(
  config: CloudServerConfig,
  database: Kysely<CloudDatabase>,
  authenticationEmail: AuthenticationEmailService | undefined
): BetterAuthOptions['emailAndPassword'] {
  const hasPassword = async (userId: string) =>
    Boolean(
      await database
        .selectFrom('account')
        .select('id')
        .where('userId', '=', userId)
        .where('providerId', '=', 'credential')
        .executeTakeFirst()
    )
  if (!config.emailPasswordEnabled) return undefined
  return {
    enabled: true,
    disableSignUp: !config.emailPasswordSignUpEnabled,
    requireEmailVerification: true,
    minPasswordLength: config.emailPasswordMinimumLength,
    maxPasswordLength: config.emailPasswordMaximumLength,
    autoSignIn: false,
    resetPasswordTokenExpiresIn: config.passwordResetExpiresIn,
    revokeSessionsOnPasswordReset: true,
    // Resetting gives an account without a password one, so whoever reads the inbox of an account
    // that signs in with Google or Apple could add a way in; only a password is reset. The answer
    // stays the same, so the form tells nobody which addresses have one.
    sendResetPassword: authenticationEmail
      ? async ({ user, url, token }) => {
          if (!(await hasPassword(user.id))) return
          await authenticationEmail.sendPasswordReset({
            email: user.email,
            name: user.name,
            url,
            token
          })
        }
      : undefined,
    onPasswordReset: authenticationEmail
      ? ({ user }) =>
          authenticationEmail.sendPasswordChanged({
            email: user.email,
            name: user.name,
            userId: user.id,
            url: config.publicURL
          })
      : undefined
  }
}
