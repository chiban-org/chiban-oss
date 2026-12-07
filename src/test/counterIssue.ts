import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { evaluateGates } from '@/features/gates/evaluateGates'
import { overrideAdministrativeGate, recordStatutoryException } from '@/features/gates/overrides'
import { issueApplication } from '@/features/issuance/issueApplication'
import type { ObjectStore } from '@/features/storage/objectStore'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

export interface CounterIssue {
  applicationId: string
  issuer: Actor
  staff: Actor
  admin: Actor
  on: CivilDate
  now: Date
  store: ObjectStore
}

async function clearIssuanceGates(db: Db, issue: CounterIssue): Promise<void> {
  const app = await loadApplicationContext(db, issue.applicationId, signal)
  if (app === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no application')
  const results = await db.transaction((tx) => evaluateGates(tx, app, 'active', issue.on, signal))
  for (const gate of results.filter((g) => g.effective === 'blocked')) {
    const cleared =
      gate.kind === 'administrative'
        ? await overrideAdministrativeGate(
            db,
            issue.staff,
            {
              applicationId: issue.applicationId,
              gateKey: gate.key,
              reason: 'Cleared for a test.',
            },
            signal,
          )
        : await recordStatutoryException(
            db,
            issue.admin,
            {
              applicationId: issue.applicationId,
              gateKey: gate.key,
              legalAuthority: { citation: 'Town rule 1', explanation: 'Cleared for a test.' },
            },
            signal,
          )
    if (!cleared.ok) throw new AppError(ErrorIds.DB_INVARIANT, `gate ${gate.key} not cleared`)
  }
}

export async function issueAtCounter(db: Db, issue: CounterIssue) {
  await clearIssuanceGates(db, issue)
  return await issueApplication(db, issue.issuer, { applicationId: issue.applicationId }, signal, {
    store: issue.store,
    now: issue.now,
  })
}
