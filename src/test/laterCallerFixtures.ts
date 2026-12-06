import { expect } from 'vitest'
import type { Db } from '@/db/client'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import { getPublished } from '@/features/config/store'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { applicationMover, at } from '@/test/applicationMoveWorld'
import { fileApplication } from '@/test/applicationParity'
import { saveAndPublish } from '@/test/configFixtures'

const signal = new AbortController().signal

export const REVIEWLESS_WORKFLOW: ApplicationTypeBody['workflow'] = {
  allowsDirectIssue: false,
  substeps: [],
  closesOn: 'staff_closes',
  reviewRequired: false,
}

export async function publishVariant(
  db: Db,
  world: AppLifecycleWorld,
  key: string,
  patch: Partial<ApplicationTypeBody>,
): Promise<void> {
  const base = (await getPublished(db, 'application_type', 'BP', signal))
    ?.body as ApplicationTypeBody
  await saveAndPublish(db, world.admin, 'application_type', key, {
    ...base,
    key,
    label: key,
    prefix: key,
    workflow: REVIEWLESS_WORKFLOW,
    ...patch,
  })
}

export async function filedCase(
  db: Db,
  world: AppLifecycleWorld,
  typeKey: string,
): Promise<CaseRef> {
  const made = await makeApplication(db, world, {}, at('2027-03-01'), typeKey)
  await fileApplication(db, world, made.applicationId, '2027-03-01')
  return { kind: 'application', id: made.applicationId }
}

const REQUESTS = {
  complete: { purpose: 'complete', coreTarget: 'under_review' },
  decide: { purpose: 'decide', coreTarget: 'decided', outcome: 'approved' },
  issue: { purpose: 'issue', coreTarget: 'issued' },
} as const

const DAYS = { complete: '2027-03-03', decide: '2027-03-10', issue: '2027-03-12' }

export async function playTo(
  db: Db,
  world: AppLifecycleWorld,
  target: CaseRef,
  steps: (keyof typeof REQUESTS)[],
): Promise<void> {
  const mover = applicationMover(db, world)
  for (const step of steps) {
    const moved = await mover.move(target.id, world.staff, REQUESTS[step], DAYS[step])
    expect(moved.ok).toBe(true)
  }
}

export async function issuedPermit(
  db: Db,
  world: AppLifecycleWorld,
  typeKey = 'REV',
): Promise<CaseRef> {
  const target = await filedCase(db, world, typeKey)
  await playTo(db, world, target, ['complete', 'decide', 'issue'])
  return target
}

export async function publishReviewlessPermit(db: Db, world: AppLifecycleWorld): Promise<void> {
  await publishVariant(db, world, 'REV', {})
}
