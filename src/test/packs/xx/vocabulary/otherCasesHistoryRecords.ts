import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import type { Actor } from '@/features/auth/actor'
import { addFineEntry } from '@/features/citations/fineSchedule'
import { issueCitation } from '@/features/citations/issue'
import { moveEnforcementCase, openEnforcementCase } from '@/features/enforcement/cases'
import { designateEnforcementOfficer } from '@/features/enforcement/designations'
import { recordFinding } from '@/features/enforcement/findings'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { logRequest } from '@/features/rtk/requests'
import type { ObjectStore } from '@/features/storage/objectStore'
import { at } from '@/test/applicationMoveWorld'
import { type EnforcementWorld, must, setupEnforcementWorld } from '@/test/enforcementFixtures'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { XX_CITATION_OPTIONS_ON } from '@/test/packs/xx/citation'
import { addDays, type CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

export interface RespondentWorld extends EnforcementWorld {
  entryId: string
}

export interface Respondent {
  name: string
  address: string
}

export async function respondentWorld(db: Db): Promise<RespondentWorld> {
  const world = await setupEnforcementWorld(db)
  await publishLocalOptions(db, world.admin, XX_CITATION_OPTIONS_ON)
  const officer = {
    userId: world.staff.userId,
    title: 'Code Enforcement Officer',
    adoptingAuthority: 'Select Board',
    adoptedOn: '2025-01-05',
  }
  must(await designateEnforcementOfficer(db, world.admin, officer, signal), 'designate')
  const fine = {
    offerKey: 'zoning',
    ordinanceSection: 'Vellmora Zoning Code 7.2',
    label: 'Parking in a front yard',
    fine: { kind: 'two_fines' as const, uncontestedFineCents: 5000, contestedMaxCents: 25000 },
    effectiveFrom: '2025-01-01' as CivilDate,
    civilOffenseConfirmed: true,
  }
  const entry = must(await addFineEntry(db, world.admin, fine, signal), 'fine entry')
  return { ...world, entryId: entry.entryId }
}

export async function citationIssuedOn(
  db: Db,
  store: ObjectStore,
  world: RespondentWorld,
  issue: Respondent & { on: string },
): Promise<CaseRef> {
  const now = at(issue.on)
  const before = addDays(issue.on as CivilDate, -1)
  const opened = must(
    await openEnforcementCase(db, world.staff, { locationText: issue.address }, signal, now),
    'open case',
  )
  const investigate = {
    caseId: opened.caseId,
    purpose: 'investigate' as const,
    expectedRowVersion: 1,
  }
  must(await moveEnforcementCase(db, world.staff, investigate, signal, now), 'investigate')
  const facts = 'Cars were parked in the front yard.'
  const finding = must(
    await recordFinding(
      db,
      world.staff,
      {
        caseId: opened.caseId,
        provisionKind: 'zoning_ordinance',
        provisionRef: 'Vellmora Zoning Code 7.2',
        facts,
        inspectionDate: before,
      },
      signal,
      now,
    ),
    'finding',
  )
  const issued = must(
    await issueCitation(
      db,
      store,
      world.staff,
      {
        caseId: opened.caseId,
        findingId: finding.findingId,
        fineEntryId: world.entryId,
        issuedOn: issue.on as CivilDate,
        issuedAtMinute: 840,
        violatorName: issue.name,
        violatorAddress: issue.address,
        offenseOn: before,
        offenseAtMinute: 570,
        facts,
        service: { method: 'personal' },
        deliveredToOfficial: { name: 'Dana Clerk', on: issue.on as CivilDate },
      },
      signal,
      now,
    ),
    'issue citation',
  )
  return { kind: 'citation', id: issued.citationId }
}

export async function requestReceivedOn(
  db: Db,
  actor: Actor,
  request: { on: string; contact: string },
): Promise<CaseRef> {
  const logged = await logRequest(
    db,
    actor,
    {
      receivedOn: request.on,
      receivedVia: 'email',
      requesterName: 'Jordan Reyes',
      requesterContact: request.contact,
      description: 'The Birch Lane owner letters',
    },
    signal,
    at(request.on),
  )
  if (!logged.ok) throw new AppError(ErrorIds.DB_INVARIANT, `log failed: ${logged.error}`)
  return { kind: 'records_request', id: logged.value.requestId }
}
