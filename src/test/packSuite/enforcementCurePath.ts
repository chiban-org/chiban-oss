import { applyCureProcedure } from '@/features/enforcement/cureNotices'
import { cureHelpers } from '@/test/cureFixtures'
import { must } from '@/test/packSuite/enforcementMust'
import type { EnforcementPathDrive } from '@/test/packSuite/enforcementOrderPath'

const signal = new AbortController().signal

export async function curePath(
  { db, world, enforcement, detail }: EnforcementPathDrive,
  ruleKey: string,
  caseId: string,
) {
  const helpers = cureHelpers(db, enforcement, world.store)
  const applied = await applyCureProcedure(db, world.staff, { caseId, ruleKey }, signal)
  must(applied, 'cure procedure')
  const findings = (await detail(caseId)).findings
  must(
    await helpers.send(
      caseId,
      findings.map((finding) => finding.id),
    ),
    'cure notice',
  )
  return {
    caseId,
    heading: 'Cure notice',
    documentId: (await detail(caseId)).cure.notices[0]?.documentId ?? null,
  }
}
