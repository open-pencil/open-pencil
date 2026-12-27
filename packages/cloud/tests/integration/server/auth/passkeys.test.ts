import { describe, expect, test } from 'bun:test'

import {
  createAccountAuthenticationFixture,
  createVerifiedCredentialAccount,
  withCookie
} from '#cloud-tests/helpers/account-authentication'
import * as v from 'valibot'

const credentialsSchema = v.object({
  allowCredentials: v.array(v.object({ id: v.string() }))
})
const exclusionsSchema = v.object({
  excludeCredentials: v.array(v.object({ id: v.string() }))
})
const passkeysSchema = v.array(v.object({ credentialID: v.string() }))

describe('passkeys', () => {
  test('reads back the credentials an account already registered', async () => {
    const fixture = await createAccountAuthenticationFixture()
    try {
      const account = await createVerifiedCredentialAccount(fixture, {
        email: 'passkeys@example.com',
        name: 'Passkeys',
        password: 'a sufficiently long password',
        approved: true
      })
      const session = await fixture.database
        .selectFrom('session')
        .select('id')
        .where('userId', '=', account.userId)
        .executeTakeFirstOrThrow()
      await fixture.database
        .insertInto('passkey')
        .values({
          id: crypto.randomUUID(),
          name: 'Laptop',
          publicKey: 'public-key',
          userId: account.userId,
          credentialId: 'registered-credential',
          counter: 0,
          deviceType: 'singleDevice',
          backedUp: false,
          transports: 'internal',
          createdAt: new Date(),
          aaguid: null
        })
        .execute()
      // As registering it would, the passkey counts as proved for the session that added it.
      await fixture.database
        .insertInto('mfaAssurance')
        .values({
          sessionId: session.id,
          userId: account.userId,
          method: 'passkey',
          verifiedAt: new Date()
        })
        .execute()
      const get = async (path: string) => {
        const response = await fixture.app.fetch(
          new Request(`https://cloud.example.com/api/auth/passkey/${path}`, {
            ...withCookie(account.sessionCookie)
          })
        )
        expect(response.status).toBe(200)
        const body: unknown = await response.json()
        return body
      }

      const authentication = v.parse(credentialsSchema, await get('generate-authenticate-options'))
      expect(authentication.allowCredentials.map((credential) => credential.id)).toEqual([
        'registered-credential'
      ])
      const registration = v.parse(exclusionsSchema, await get('generate-register-options'))
      expect(registration.excludeCredentials.map((credential) => credential.id)).toEqual([
        'registered-credential'
      ])
      const passkeys = v.parse(passkeysSchema, await get('list-user-passkeys'))
      expect(passkeys.map((passkey) => passkey.credentialID)).toEqual(['registered-credential'])
    } finally {
      await fixture.close()
    }
  })
})
