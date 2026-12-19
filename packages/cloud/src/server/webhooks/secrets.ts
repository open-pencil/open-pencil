import * as v from 'valibot'

import { decryptWebhookValue, encryptWebhookValue } from './crypto'

/** A secret a rotation replaced, which keeps signing beside the new one until it expires. */
const previousSecretsSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.array(v.object({ secret: v.string(), expiresAt: v.pipe(v.string(), v.isoTimestamp()) }))
)
type PreviousSecret = v.InferOutput<typeof previousSecretsSchema>[number]

type EndpointSecrets = {
  id: string
  secretEncrypted: string
  previousSecretsEncrypted: string | null
}

/** The replaced secrets an endpoint still signs with at `at`, newest first. */
async function unexpired(
  serverSecret: string,
  endpoint: EndpointSecrets,
  at: Date
): Promise<PreviousSecret[]> {
  if (!endpoint.previousSecretsEncrypted) return []
  const previous = v.parse(
    previousSecretsSchema,
    await decryptWebhookValue(
      serverSecret,
      endpoint.id,
      'secret',
      endpoint.previousSecretsEncrypted
    )
  )
  return previous.filter((entry) => new Date(entry.expiresAt) > at)
}

/** Every secret an endpoint's deliveries are signed with at `at`: its own, then replaced ones. */
export async function signingSecrets(
  serverSecret: string,
  endpoint: EndpointSecrets,
  at: Date
): Promise<string[]> {
  const current = await decryptWebhookValue(
    serverSecret,
    endpoint.id,
    'secret',
    endpoint.secretEncrypted
  )
  const previous = await unexpired(serverSecret, endpoint, at)
  return [current, ...previous.map((entry) => entry.secret)]
}

/**
 * What a rotation at `at` writes: the new secret, and the one it replaces, which signs until
 * `expiresAt`, with any earlier ones that have not expired.
 */
export async function rotatedSecrets(
  serverSecret: string,
  endpoint: EndpointSecrets,
  secret: string,
  at: Date,
  expiresAt: Date
): Promise<{ secretEncrypted: string; previousSecretsEncrypted: string }> {
  const replaced = await decryptWebhookValue(
    serverSecret,
    endpoint.id,
    'secret',
    endpoint.secretEncrypted
  )
  const previous: PreviousSecret[] = [
    { secret: replaced, expiresAt: expiresAt.toISOString() },
    ...(await unexpired(serverSecret, endpoint, at))
  ]
  return {
    secretEncrypted: await encryptWebhookValue(serverSecret, endpoint.id, 'secret', secret),
    previousSecretsEncrypted: await encryptWebhookValue(
      serverSecret,
      endpoint.id,
      'secret',
      JSON.stringify(previous)
    )
  }
}
