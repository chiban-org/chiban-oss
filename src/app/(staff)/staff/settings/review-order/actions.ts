'use server'

import { z } from 'zod'
import { transactionResult } from '@/db/transactionResult'
import { requireCapability } from '@/features/authz/capabilities'
import { publishNewVersion } from '@/features/config/publish'
import { orderingBodyOf } from '@/features/slots/orderingForm'
import { publishFailureCopy } from '@/features/slots/publishCopy'
import { type ActionResult, errorCopy } from '@/server/actionRunner'
import { runStaffForm } from '@/server/formInput'

const ANY_FIELDS = z.record(z.string(), z.unknown())

export async function publishReviewOrderAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, ANY_FIELDS, async ({ db, actor, signal }, values) => {
    const allowed = await requireCapability(db, actor.userId, 'config.edit', signal)
    if (!allowed.ok) return { ok: false, error: errorCopy('forbidden') }
    const body = orderingBodyOf(values)
    const published = await transactionResult(db, (tx) =>
      publishNewVersion(
        tx,
        actor,
        { kind: 'ordering_slots', key: 'default', body },
        'config.publish',
        signal,
      ),
    )
    return published.ok
      ? { ok: true, message: 'The review order is published.' }
      : { ok: false, error: publishFailureCopy(published.error) }
  })
}
