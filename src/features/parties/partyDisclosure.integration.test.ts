import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Actor } from '@/features/auth/actor'
import { disclosureOf } from '@/features/disclosure/disclosureOf'
import { refreshDisclosuresForDay } from '@/features/disclosure/refresh'
import { getCase } from '@/features/enforcement/access'
import { moveEnforcementCase } from '@/features/enforcement/cases'
import { recordComplaint } from '@/features/enforcement/complaints'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import type { FactCondition, StatePack } from '@/features/packs/schema'
import { closureLockFirst } from '@/test/caseLockRace'
import { makeTestDb, type TestDb } from '@/test/db'
import { at } from '@/test/enforcementCaseFixtures'
import { setupEnforcementWorld } from '@/test/enforcementFixtures'
import { XX_DISCLOSURE_PACK, XX_RECORDS_ACT_3 } from '@/test/packs/xx/disclosure'
import { submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'
import { registerParty, setPartyStatus } from './registry'
import { linkSubjectParty } from './subjectParties'

const signal = new AbortController().signal
const CONTRACTOR = 'xx.licensed_contractor'
const CONTRACTOR_ROLE = 'xx.responsible_contractor'

const LICENSED_CONTRACTOR: FactCondition = {
  fact: 'registeredParty',
  role: CONTRACTOR_ROLE,
  status: ['active'],
  credentialValid: true,
}

const PACK: StatePack = {
  ...XX_DISCLOSURE_PACK,
  manifest: {
    ...XX_DISCLOSURE_PACK.manifest,
    partyKinds: [
      {
        key: CONTRACTOR,
        label: 'Licensed contractor',
        credentialLabel: 'Licence number',
        citation: XX_RECORDS_ACT_3,
      },
    ],
    disclosure: [
      {
        caseKind: 'enforcement_case',
        disclosable: LICENSED_CONTRACTOR,
        citation: XX_RECORDS_ACT_3,
      },
    ],
  },
}

let handle: TestDb
let officer: Actor
let partyId: string

async function investigatedCase(): Promise<CaseRef> {
  const made = await recordComplaint(
    handle.db,
    officer,
    {
      channel: 'staff_entry',
      locationText: '14 Birch Lane',
      description: 'A deck went up without a permit.',
      name: 'Pat Neighbor',
    },
    signal,
    at('2027-02-01'),
  )
  if (!made.ok) throw new AppError(ErrorIds.DB_INVARIANT, made.error)
  const ref: CaseRef = { kind: 'enforcement_case', id: made.value.caseId }
  const moved = await moveEnforcementCase(
    handle.db,
    officer,
    { caseId: ref.id, purpose: 'investigate', expectedRowVersion: 1 },
    signal,
    at('2027-02-01'),
  )
  if (!moved.ok) throw new AppError(ErrorIds.DB_INVARIANT, moved.error)
  return ref
}

const link = (ref: CaseRef) =>
  handle.db.transaction((tx) =>
    linkSubjectParty(tx, { case: ref, partyId, role: CONTRACTOR_ROLE }, officer, signal),
  )

async function disclosedCase(): Promise<CaseRef> {
  const ref = await investigatedCase()
  await link(ref)
  await submitPanelForm(
    handle.db,
    officer,
    ref,
    'log_note',
    { acted_on: '2027-02-02' },
    at('2027-02-02'),
  )
  return ref
}

const publicView = (ref: CaseRef) => getCase(handle.db, null, ref.id, signal)
const HIDDEN = { ok: false, error: 'not_found' }

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(PACK)
  officer = (await setupEnforcementWorld(handle.db)).staff
  const registered = await handle.db.transaction((tx) =>
    registerParty(
      tx,
      {
        partyKind: CONTRACTOR,
        name: 'Ridgeline Decks',
        credential: 'LC-0042',
        credentialExpiresOn: '2027-03-31' as CivilDate,
        registeredOn: '2026-10-01' as CivilDate,
      },
      officer,
      signal,
    ),
  )
  if (!registered.ok) throw new AppError(ErrorIds.DB_INVARIANT, registered.error)
  partyId = registered.value.partyId
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const revoke = () =>
  handle.db.transaction((tx) => setPartyStatus(tx, { partyId, status: 'revoked' }, officer, signal))

describe('a disclosure rule that reads a registered party', () => {
  it('withdraws the case from the public once the party is revoked', async () => {
    const ref = await disclosedCase()
    expect((await disclosureOf(handle.db, ref, signal)).disclosable).toBe(true)
    expect(await publicView(ref)).toMatchObject({ ok: true })
    expect(await revoke()).toMatchObject({ ok: true })
    expect((await disclosureOf(handle.db, ref, signal)).disclosable).toBe(false)
    expect(await publicView(ref)).toEqual(HIDDEN)
  })

  it('waits for an office closure edit before it sets a party status', async () => {
    const ref = await disclosedCase()
    const { waited, free, result } = await closureLockFirst(handle.db, ref, revoke)
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
    expect(result).toMatchObject({ ok: true })
  })

  it('discloses the case once the party is linked, without waiting for a move', async () => {
    const ref = await investigatedCase()
    expect(await publicView(ref)).toEqual(HIDDEN)
    expect(await link(ref)).toMatchObject({ ok: true })
    expect(await publicView(ref)).toMatchObject({ ok: true })
  })

  it('withdraws the case in the daily run once the credential has expired', async () => {
    const ref = await disclosedCase()
    const day = (on: string) =>
      handle.db.transaction((tx) => refreshDisclosuresForDay(tx, on as CivilDate, signal))
    await day('2027-03-31')
    expect(await publicView(ref)).toMatchObject({ ok: true })
    await day('2027-04-01')
    expect(await publicView(ref)).toEqual(HIDDEN)
  })
})
