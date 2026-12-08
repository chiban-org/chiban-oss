import type { Db } from '@/db/client'
import type { Actor } from '@/features/auth/actor'
import { recordCourtStep } from '@/features/enforcement/courtSteps'
import { listRecipient, recordRoleCheck } from '@/features/enforcement/service'
import { recordServiceEvent } from '@/features/enforcement/serviceEvents'
import type { ObjectStore } from '@/features/storage/objectStore'
import { pdfBytes, uploadAs } from '@/test/documentFixtures'
import { type EnforcementWorld, type IssuedOrder, must } from '@/test/enforcementFixtures'

const signal = new AbortController().signal
export const SERVICE_CLOCK = new Date('2027-12-31T15:00:00Z')

export async function uploadProof(
  db: Db,
  store: ObjectStore,
  actor: Actor,
  caseId: string,
  title = 'Return of service',
  docKind: 'service_proof' | 'court_document' | 'enforcement_photo' = 'service_proof',
): Promise<string> {
  const up = await uploadAs(
    db,
    store,
    actor,
    { kind: 'enforcement_case', id: caseId },
    pdfBytes(`${title}-${Math.random()}`),
    { title, docKind },
  )
  return up.documentId
}

export interface ServedOrder extends IssuedOrder {
  ownerId: string
}

export async function completeService(
  db: Db,
  store: ObjectStore,
  world: EnforcementWorld,
  order: IssuedOrder,
  servedOn: string,
): Promise<ServedOrder> {
  const owner = must(
    await listRecipient(
      db,
      world.staff,
      {
        orderId: order.orderId,
        role: 'record_owner',
        name: 'Pat Owner',
        address: '14 Birch Lane',
        source: 'CAMA owner',
      },
      signal,
    ),
    'owner',
  )
  must(
    await recordRoleCheck(
      db,
      world.staff,
      {
        orderId: order.orderId,
        role: 'taxpayer',
        outcome: 'same_as_owner',
        basis: 'Tax bill goes to the owner',
        checkedOn: servedOn,
      },
      signal,
    ),
    'taxpayer',
  )
  for (const role of ['occupying_tenant', 'person_in_control', 'mortgagee_of_record'] as const) {
    must(
      await recordRoleCheck(
        db,
        world.staff,
        {
          orderId: order.orderId,
          role,
          outcome: 'none_exist',
          basis: 'Registry search on file',
          checkedOn: servedOn,
        },
        signal,
      ),
      role,
    )
  }
  must(
    await recordServiceEvent(
      db,
      world.staff,
      {
        orderId: order.orderId,
        recipientId: owner.recipientId,
        method: 'in_hand',
        servedOn,
        serverName: 'Sheriff Dale',
        serverRole: 'sheriff',
        proofDocumentId: await uploadProof(db, store, world.staff, order.caseId),
      },
      signal,
      SERVICE_CLOCK,
    ),
    'service',
  )
  return { ...order, ownerId: owner.recipientId }
}

export type StepKind = 'filed_with_clerk' | 'motion_to_enforce' | 'judgment'

export function makeStepper(
  db: Db,
  store: ObjectStore,
  world: EnforcementWorld,
  order: IssuedOrder,
  now: Date,
) {
  return async (
    kind: StepKind,
    occurredOn: string,
    extra: Partial<Parameters<typeof recordCourtStep>[2]> = {},
  ) =>
    await recordCourtStep(
      db,
      world.staff,
      {
        orderId: order.orderId,
        kind,
        occurredOn,
        court: 'District Court, Alder Pond Division',
        docket: '2027-CV-0042',
        documentId: await uploadProof(
          db,
          store,
          world.staff,
          order.caseId,
          'Court filing',
          'court_document',
        ),
        ...extra,
      },
      signal,
      now,
    )
}

export async function judgmentFor(
  db: Db,
  store: ObjectStore,
  world: EnforcementWorld,
  order: IssuedOrder,
  outcome: 'affirmed' | 'modified' | 'annulled' = 'affirmed',
): Promise<string> {
  const later = new Date('2027-07-20T15:00:00Z')
  const step = makeStepper(db, store, world, order, later)
  await completeService(db, store, world, order, '2027-03-01')
  must(await step('filed_with_clerk', '2027-03-10'), 'file')
  must(await step('motion_to_enforce', '2027-03-23'), 'motion')
  const judgment = must(
    await step('judgment', '2027-06-18', { judgmentOutcome: outcome }),
    'judgment',
  )
  return judgment.stepId
}
