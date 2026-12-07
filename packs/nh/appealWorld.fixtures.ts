import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { recordCodeEdition } from '@/features/building/codeEdition'
import { recordRegionalImpactDetermination } from '@/features/building/regionalImpact'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication, type PermitWorld } from '@/test/applicationFixtures'
import { applicationMover, at } from '@/test/applicationMoveWorld'
import { fileApplication } from '@/test/applicationParity'
import { publishVariant } from '@/test/laterCallerFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

export const NH_ISSUED_ON = '2027-03-01'

type Purpose = 'complete' | 'decide' | 'issue'

export async function movedBy(
  db: Db,
  world: PermitWorld,
  id: string,
  move: { purpose: Purpose; outcome?: string; on: string },
): Promise<void> {
  const { on, ...request } = move
  const mover = applicationMover(db, world as unknown as AppLifecycleWorld)
  const moved = await mover.move(id, world.staff, request, on)
  if (!moved.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, `${request.purpose}: ${JSON.stringify(moved)}`)
  }
}

async function readyToIssue(db: Db, world: PermitWorld, applicationId: string): Promise<void> {
  const edition = await recordCodeEdition(db, world.staff, { applicationId }, signal)
  if (!edition.ok) throw new AppError(ErrorIds.DB_INVARIANT, `code edition: ${edition.error}`)
  const determination = await recordRegionalImpactDetermination(
    db,
    world.staff,
    { applicationId, determination: 'no', determinedOn: '2027-02-16' as CivilDate },
    signal,
  )
  if (!determination.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, `regional impact: ${determination.error}`)
  }
}

export async function issuedNhBuildingPermit(
  db: Db,
  world: PermitWorld,
  issuedOn: string = NH_ISSUED_ON,
): Promise<string> {
  const lifecycleWorld = world as unknown as AppLifecycleWorld
  await publishVariant(db, lifecycleWorld, 'REV', {})
  const made = await makeApplication(db, world, {}, at('2027-02-15'), 'REV')
  await fileApplication(db, lifecycleWorld, made.applicationId, '2027-02-15')
  await readyToIssue(db, world, made.applicationId)
  await movedBy(db, world, made.applicationId, { purpose: 'complete', on: '2027-02-17' })
  await movedBy(db, world, made.applicationId, {
    purpose: 'decide',
    outcome: 'approved',
    on: '2027-02-24',
  })
  await movedBy(db, world, made.applicationId, { purpose: 'issue', on: issuedOn })
  return made.applicationId
}
