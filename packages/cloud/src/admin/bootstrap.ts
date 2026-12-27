import type { CloudDatabase } from '#cloud/server/db'
import type { Kysely } from 'kysely'

import { normalizeEnrollmentEmail } from './enrollment/service'

/** Who the audit trail names for what the admin command did, since no account did it. */
export const ADMIN_BOOTSTRAP_ACTOR = 'cli-bootstrap'

/**
 * Approves an email's enrollment from the admin command, whether or not that person has asked
 * yet, for a deployment with no administrator to approve it in the console. As a review there
 * does, it binds the account that already uses the address, which keeps the approval when that
 * account changes its address (`followEmailChange`), and records the approval in the audit trail.
 */
export async function approveEnrollmentByEmail(
  database: Kysely<CloudDatabase>,
  email: string
): Promise<string> {
  const normalized = normalizeEnrollmentEmail(email)
  await database.transaction().execute(async (transaction) => {
    // Only an account that verified the address takes the approval now; one that merely claims
    // it is left out, and its owner's account takes it when they verify.
    const user = await transaction
      .selectFrom('user')
      .select('id')
      .where('email', '=', normalized)
      .where('emailVerified', '=', true)
      .executeTakeFirst()
    const review = {
      status: 'approved',
      reviewedAt: new Date(),
      reviewedBy: ADMIN_BOOTSTRAP_ACTOR,
      reviewNote: 'Approved through CLI bootstrap',
      ...(user ? { approvedUserId: user.id } : {})
    } as const
    const enrollment = await transaction
      .insertInto('enrollment')
      .values({ id: crypto.randomUUID(), emailNormalized: normalized, ...review })
      .onConflict((conflict) => conflict.column('emailNormalized').doUpdateSet(review))
      .returning('id')
      .executeTakeFirstOrThrow()
    await transaction
      .insertInto('adminAuditEvent')
      .values({
        id: crypto.randomUUID(),
        actorUserId: ADMIN_BOOTSTRAP_ACTOR,
        action: 'enrollment.approved',
        subjectType: 'enrollment',
        subjectId: enrollment.id,
        metadata: { email: normalized }
      })
      .execute()
  })
  return normalized
}

/**
 * Makes an existing account a deployment administrator from the admin command, recorded in the
 * audit trail as the console records a grant. The account exists once its person has signed in,
 * and must have verified the address, so an account that only claims it never becomes one.
 */
export async function grantDeploymentAdminByEmail(
  database: Kysely<CloudDatabase>,
  email: string
): Promise<{ email: string; userId: string }> {
  const normalized = normalizeEnrollmentEmail(email)
  return database.transaction().execute(async (transaction) => {
    const user = await transaction
      .updateTable('user')
      .set({ role: 'admin' })
      .where('email', '=', normalized)
      .where('emailVerified', '=', true)
      .returning('id')
      .executeTakeFirst()
    if (!user) {
      throw new Error(
        `No account has verified ${normalized}; that person signs in once and verifies it first`
      )
    }
    await transaction
      .insertInto('adminAuditEvent')
      .values({
        id: crypto.randomUUID(),
        actorUserId: ADMIN_BOOTSTRAP_ACTOR,
        action: 'user.admin-granted',
        subjectType: 'user',
        subjectId: user.id,
        metadata: { email: normalized }
      })
      .execute()
    return { email: normalized, userId: user.id }
  })
}
