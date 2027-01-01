import { afterEach, describe, expect, test } from 'bun:test'

import {
  accountAuthenticationConfig,
  createAccountAuthenticationFixture,
  createVerifiedCredentialAccount
} from '#cloud-tests/helpers/account-authentication'
import { adminContractClient, outcome } from '#cloud-tests/helpers/contract'
import { createAdminUserService, createBetterAuthAdapter } from '#cloud/server'
import type { KyselyPlugin } from 'kysely'

const config = { ...accountAuthenticationConfig, deploymentAdminMFARequired: false }

const opened: { close(): Promise<void> }[] = []
afterEach(async () => {
  for (const fixture of opened.splice(0)) await fixture.close()
})

/** Puts a network between the server and its database, so requests at once run side by side. */
const distance: KyselyPlugin = {
  transformQuery: ({ node }) => node,
  async transformResult({ result }) {
    await Bun.sleep(1)
    return result
  }
}

/** Two signed-in administrators of one deployment, and who still can administer it. */
async function administrators() {
  const fixture = await createAccountAuthenticationFixture({ config })
  opened.push(fixture)
  const administrator = async (name: string) => {
    const { userId, sessionCookie } = await createVerifiedCredentialAccount(fixture, {
      email: `${name.toLowerCase()}@example.com`,
      name,
      password: 'correct horse battery staple',
      approved: true
    })
    await fixture.database
      .updateTable('user')
      .set({ role: 'admin' })
      .where('id', '=', userId)
      .execute()
    const client = adminContractClient(fixture.app, {
      Origin: config.publicURL,
      Cookie: sessionCookie
    })
    return { userId, client, headers: new Headers({ Cookie: sessionCookie }) }
  }
  const ada = await administrator('Ada')
  const grace = await administrator('Grace')
  const active = async () =>
    (
      await fixture.database
        .selectFrom('user')
        .select('id')
        .where('role', '=', 'admin')
        .where('banned', 'is not', true)
        .execute()
    ).map((user) => user.id)
  return { ada, grace, active, database: fixture.database }
}

describe('taking an administrator out', () => {
  test.each(['demote', 'suspend'] as const)(
    'leaves one when two %s each other at once',
    async (action) => {
      const { ada, grace, active, database } = await administrators()
      const far = database.withPlugin(distance)
      const users = createAdminUserService(far, createBetterAuthAdapter(config, far))
      const out = (by: typeof ada, userId: string) =>
        action === 'demote'
          ? users.setAdmin(by.headers, by.userId, userId, false)
          : users.ban(by.userId, userId)
      const ended = await Promise.allSettled([out(ada, grace.userId), out(grace, ada.userId)])
      expect(await active()).toHaveLength(1)
      expect(
        ended.filter((end) => end.status === 'rejected').map((end) => end.reason.code)
      ).toEqual(['last_admin_required'])
    }
  )

  test('ends the sessions of a suspended account and records it with its reason', async () => {
    const { ada, grace, database } = await administrators()
    await ada.client.ban({ body: { userId: grace.userId, reason: 'Left the team' } })
    const user = await database
      .selectFrom('user')
      .select(['banned', 'banReason', 'role'])
      .where('id', '=', grace.userId)
      .executeTakeFirstOrThrow()
    expect(user).toEqual({ banned: true, banReason: 'Left the team', role: 'admin' })
    const sessions = database.selectFrom('session').select('id').where('userId', '=', grace.userId)
    expect(await sessions.execute()).toEqual([])
    const events = await database
      .selectFrom('adminAuditEvent')
      .select(['action', 'subjectId'])
      .execute()
    expect(events).toEqual([{ action: 'user.banned', subjectId: grace.userId }])
  })

  test('demotes a suspended administrator while another is active, however its ID is spelled', async () => {
    const { ada, grace, active, database } = await administrators()
    await ada.client.ban({ body: { userId: grace.userId } })
    const demoted = ada.client.setAdmin({
      body: { userId: grace.userId.toUpperCase(), enabled: false }
    })
    expect(await outcome(demoted)).toBe('ok')
    const user = await database
      .selectFrom('user')
      .select('role')
      .where('id', '=', grace.userId)
      .executeTakeFirstOrThrow()
    expect(user.role).toBe('user')
    expect(await active()).toEqual([ada.userId])
  })

  test('refuses an administrator’s own account, however its ID is spelled', async () => {
    const { ada, active } = await administrators()
    const userId = ada.userId.toUpperCase()
    const refused = { status: 400, code: 'self_admin_action_forbidden' }
    expect(await outcome(ada.client.ban({ body: { userId } }))).toEqual(refused)
    expect(await outcome(ada.client.setAdmin({ body: { userId, enabled: false } }))).toEqual(
      refused
    )
    expect(await active()).toHaveLength(2)
  })

  test('answers not found for an account that is gone', async () => {
    const { ada } = await administrators()
    const userId = crypto.randomUUID()
    const demoted = ada.client.setAdmin({ body: { userId, enabled: false } })
    expect(await outcome(demoted)).toMatchObject({ status: 404 })
    expect(await outcome(ada.client.ban({ body: { userId } }))).toMatchObject({ status: 404 })
  })
})
