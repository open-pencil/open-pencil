import type { CloudServerConfig } from '#cloud/server/config'
import type { BetterAuthPlugin } from 'better-auth'
import { genericOAuth, type GenericOAuthConfig } from 'better-auth/plugins'
import { joinURL } from 'ufo'

/** The provider's ID, which its callback address and the accounts linked through it carry. */
export const OIDC_PROVIDER = 'oidc'
const SCOPES = ['openid', 'profile', 'email']

type Profile = { name?: unknown; preferred_username?: unknown; email?: unknown }

/** What to call the person: not every provider sends `name`, which an account needs. */
function profileName(profile: Profile): string {
  const names = [profile.name, profile.preferred_username, profile.email]
  return names.find((name): name is string => typeof name === 'string' && name.trim() !== '') ?? ''
}

function providerConfig(config: CloudServerConfig): GenericOAuthConfig | null {
  if (!config.oidcIssuer || !config.oidcClientId || !config.oidcClientSecret) return null
  return {
    providerId: OIDC_PROVIDER,
    discoveryUrl: joinURL(config.oidcIssuer, '.well-known/openid-configuration'),
    // Without the provider's keys the ID token could only be read, never checked.
    requireIdTokenVerification: true,
    clientId: config.oidcClientId,
    clientSecret: config.oidcClientSecret,
    scopes: SCOPES,
    mapProfileToUser: (profile) => ({ name: profileName(profile) })
  }
}

/** Whether the deployment signs people in through an OpenID Connect provider of its own. */
export function oidcConfigured(config: CloudServerConfig): boolean {
  return providerConfig(config) !== null
}

/**
 * Sign-in through the deployment's own OpenID Connect provider, as one of Better Auth's social
 * providers; none where it is not configured.
 *
 * Better Auth would read the provider's discovery document whenever it is built, which on Workers
 * is every request, and every request would wait on the provider. The provider starts instead as
 * one whose discovery is still to be read, which the plugin does, with a time limit, for the first
 * request that names it.
 */
export function oidcProvider(config: CloudServerConfig): BetterAuthPlugin[] {
  const provider = providerConfig(config)
  if (!provider) return []
  return [
    {
      ...genericOAuth({ config: [provider] }),
      init: () => ({
        context: { genericOAuthPendingDiscovery: new Map([[provider.providerId, provider]]) }
      })
    }
  ]
}
