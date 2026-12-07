'use server'

import { z } from 'zod'
import { transactionResult } from '@/db/transactionResult'
import { requireCapability } from '@/features/authz/capabilities'
import { publishNewVersion } from '@/features/config/publish'
import { authorityBodyOf } from '@/features/slots/authorityForm'
import { publishFailureCopy } from '@/features/slots/publishCopy'
import { pinUnboundCases } from '@/features/slots/townBindings'
import { townToday } from '@/features/town/today'
import { type ActionResult, errorCopy } from '@/server/actionRunner'
import { runStaffForm } from '@/server/formInput'

const ANY_FIELDS = z.record(z.string(), z.unknown())

export async function publishAuthorityAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, ANY_FIELDS, async ({ db, actor, signal }, values) => {
    const allowed = await requireCapability(db, actor.userId, 'config.edit', signal)
    if (!allowed.ok) return { ok: false, error: errorCopy('forbidden') }
    const body = authorityBodyOf(values)
    if (!body.ok) return body.error
    const published = await transactionResult(db, async (tx) => {
      const done = await publishNewVersion(
        tx,
        actor,
        { kind: 'authority_slots', key: 'default', body: body.value },
        'config.publish',
        signal,
      )
      if (done.ok) await pinUnboundCases(tx, body.value, await townToday(tx, new Date(), signal))
      return done
    })
    return published.ok
      ? { ok: true, message: 'The deciding authorities are published.' }
      : { ok: false, error: publishFailureCopy(published.error) }
  })
}
