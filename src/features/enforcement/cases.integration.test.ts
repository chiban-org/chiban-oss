import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { auditLog, complaints, enforcementCases } from '@/db/schema'
import { moveEnforcementCase, openEnforcementCase } from '@/features/enforcement/cases'
import { recordComplaint } from '@/features/enforcement/complaints'
import { withState } from '@/test/caseStates'
import { makeTestDb, type TestDb } from '@/test/db'
import { expectDbError } from '@/test/dbErrors'
import { seedParcelWorld, staffActor } from '@/test/parcels'

const signal = new AbortController().signal
const NOW = new Date('2027-03-02T15:00:00Z')
const anonymousIdentityCheck = /complaints_anonymous_has_no_identity/
const anonymousComplaint = {
  number: 'CP-2027-0001',
  channel: 'anonymous_web',
  receivedOn: '2027-03-02',
  locationText: 'Birch Lane',
  descriptionOriginal: 'Junk in the yard',
} as const
let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
  await seedParcelWorld(handle.db)
})
afterEach(async () => {
  await handle.drop()
})

async function open(location = '14 Birch Lane') {
  const staff = await staffActor(handle.db, 'staff')
  const opened = await openEnforcementCase(
    handle.db,
    staff,
    { locationText: location },
    signal,
    NOW,
  )
  if (!opened.ok) throw new Error(opened.error)
  return { staff, ...opened.value }
}

describe('enforcement cases', () => {
  it('case numbers run EC-2027-0001 then EC-2027-0002', async () => {
    const first = await open()
    const second = await open('22 Pine Road')
    expect(first.number).toBe('EC-2027-0001')
    expect(second.number).toBe('EC-2027-0002')
  })

  it('anonymous channel with a name is rejected by the check constraint', async () => {
    await expect(handle.db.insert(complaints).values(anonymousComplaint)).resolves.toBeDefined()
    await handle.db.delete(complaints)
    await expectDbError(
      handle.db
        .insert(complaints)
        .values({ ...anonymousComplaint, complainantName: 'Pat Neighbor' }),
      anonymousIdentityCheck,
    )
  })

  it('anonymous channel with a creator is rejected by the check constraint', async () => {
    const staff = await staffActor(handle.db, 'staff')
    await expectDbError(
      handle.db.insert(complaints).values({ ...anonymousComplaint, createdBy: staff.userId }),
      anonymousIdentityCheck,
    )
  })

  it('transition from intake to order_issued is invalid_transition', async () => {
    const { staff, caseId } = await open()
    const result = await moveEnforcementCase(
      handle.db,
      staff,
      { caseId, purpose: 'record_order', expectedRowVersion: 1 },
      signal,
    )
    expect(result).toEqual({ ok: false, error: 'invalid_transition' })
  })

  it('walks intake to closed through the allowed transitions', async () => {
    const { staff, caseId } = await open()
    let version = 1
    for (const purpose of ['investigate', 'clear', 'close'] as const) {
      const moved = await moveEnforcementCase(
        handle.db,
        staff,
        { caseId, purpose, expectedRowVersion: version, reason: 'Nothing found' },
        signal,
        NOW,
      )
      if (!moved.ok) throw new Error(JSON.stringify(moved.error))
      version = moved.value.rowVersion
    }
    const [row] = await handle.db
      .select()
      .from(enforcementCases)
      .where(eq(enforcementCases.id, caseId))
    expect(row).toMatchObject({ status: 'closed', closedOn: '2027-03-02' })
  })

  it('closing a case with a blank reason is reason_required and leaves it open', async () => {
    const { staff, caseId } = await open()
    let version = 1
    for (const purpose of ['investigate', 'clear'] as const) {
      const moved = await moveEnforcementCase(
        handle.db,
        staff,
        { caseId, purpose, expectedRowVersion: version },
        signal,
        NOW,
      )
      if (!moved.ok) throw new Error(JSON.stringify(moved.error))
      version = moved.value.rowVersion
    }
    for (const reason of [undefined, '', '   ']) {
      const closed = await moveEnforcementCase(
        handle.db,
        staff,
        {
          caseId,
          purpose: 'close',
          expectedRowVersion: version,
          ...(reason === undefined ? {} : { reason }),
        },
        signal,
        NOW,
      )
      expect(closed).toEqual({ ok: false, error: 'reason_required' })
    }
    const closed = await moveEnforcementCase(
      handle.db,
      staff,
      {
        caseId,
        purpose: 'close',
        expectedRowVersion: version,
        reason: '  No violation on inspection  ',
      },
      signal,
      NOW,
    )
    expect(closed.ok).toBe(true)
    const [row] = await handle.db
      .select()
      .from(enforcementCases)
      .where(eq(enforcementCases.id, caseId))
    expect(row).toMatchObject({ status: 'closed', closureReason: 'No violation on inspection' })
  })

  it('a case cannot be marked violation found without a recorded finding', async () => {
    const { staff, caseId } = await open()
    const investigating = await moveEnforcementCase(
      handle.db,
      staff,
      { caseId, purpose: 'investigate', expectedRowVersion: 1 },
      signal,
      NOW,
    )
    if (!investigating.ok) throw new Error(JSON.stringify(investigating.error))
    const found = await moveEnforcementCase(
      handle.db,
      staff,
      { caseId, purpose: 'find_violation', expectedRowVersion: investigating.value.rowVersion },
      signal,
      NOW,
    )
    expect(found).toEqual({ ok: false, error: 'finding_required' })
    const [row] = await handle.db
      .select()
      .from(enforcementCases)
      .where(eq(enforcementCases.id, caseId))
    expect(row?.state).toBe('investigating')
  })

  it('order issued and in court come only from issuing an order and recording a court step', async () => {
    const { staff, caseId } = await open()
    await handle.db
      .update(enforcementCases)
      .set({ ...withState('enforcement_case', 'violation_found') })
      .where(eq(enforcementCases.id, caseId))
    const issued = await moveEnforcementCase(
      handle.db,
      staff,
      { caseId, purpose: 'record_order', expectedRowVersion: 1 },
      signal,
      NOW,
    )
    expect(issued).toEqual({ ok: false, error: 'invalid_transition' })
    await handle.db
      .update(enforcementCases)
      .set({ ...withState('enforcement_case', 'order_issued') })
      .where(eq(enforcementCases.id, caseId))
    const court = await moveEnforcementCase(
      handle.db,
      staff,
      { caseId, purpose: 'enter_court', expectedRowVersion: 1 },
      signal,
      NOW,
    )
    expect(court).toEqual({ ok: false, error: 'invalid_transition' })
  })

  it('a stale row version is stale_version', async () => {
    const { staff, caseId } = await open()
    const result = await moveEnforcementCase(
      handle.db,
      staff,
      { caseId, purpose: 'investigate', expectedRowVersion: 7 },
      signal,
    )
    expect(result).toEqual({ ok: false, error: 'stale_version' })
  })

  it('an applicant cannot open a case', async () => {
    const applicant = await staffActor(handle.db, 'applicant')
    expect(await openEnforcementCase(handle.db, applicant, { locationText: 'x' }, signal)).toEqual({
      ok: false,
      error: 'forbidden',
    })
  })

  it('a reviewer cannot change case status', async () => {
    const { caseId } = await open()
    const reviewer = await staffActor(handle.db, 'reviewer')
    expect(
      await moveEnforcementCase(
        handle.db,
        reviewer,
        { caseId, purpose: 'investigate', expectedRowVersion: 1 },
        signal,
      ),
    ).toEqual({ ok: false, error: 'forbidden' })
  })

  it('named public complaint stores contact fields visible to staff only', async () => {
    const result = await recordComplaint(
      handle.db,
      null,
      {
        channel: 'public_named',
        locationText: '14 Birch Lane',
        description: 'Unpermitted shed',
        name: 'Pat Neighbor',
        email: 'pat@example.test',
        phone: '603-555-0100',
      },
      signal,
      NOW,
    )
    if (!result.ok) throw new Error(JSON.stringify(result.error))
    const [row] = await handle.db
      .select()
      .from(complaints)
      .where(eq(complaints.id, result.value.complaintId))
    expect(row).toMatchObject({
      channel: 'public_named',
      complainantName: 'Pat Neighbor',
      complainantEmail: 'pat@example.test',
      createdBy: null,
    })
    expect(row?.caseId).not.toBeNull()
    const audit = await handle.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.entityId, result.value.complaintId))
    expect(JSON.stringify(audit)).not.toContain('pat@example.test')
  })

  it('staff entered complaints record the staff member', async () => {
    const staff = await staffActor(handle.db, 'staff')
    const result = await recordComplaint(
      handle.db,
      staff,
      { channel: 'staff_entry', locationText: 'Route 9 gravel pit', description: 'Phone call' },
      signal,
      NOW,
    )
    if (!result.ok) throw new Error(JSON.stringify(result.error))
    const [row] = await handle.db
      .select()
      .from(complaints)
      .where(eq(complaints.id, result.value.complaintId))
    expect(row?.createdBy).toBe(staff.userId)
  })

  it('a staff entered complaint from someone without the capability is forbidden', async () => {
    const applicant = await staffActor(handle.db, 'applicant')
    expect(
      await recordComplaint(
        handle.db,
        applicant,
        { channel: 'staff_entry', locationText: 'x', description: 'y' },
        signal,
      ),
    ).toEqual({ ok: false, error: 'forbidden' })
  })

  it('an over-long description is invalid', async () => {
    const result = await recordComplaint(
      handle.db,
      null,
      { channel: 'public_named', locationText: 'x', description: 'a'.repeat(5001) },
      signal,
    )
    expect(result).toEqual({ ok: false, error: 'invalid' })
  })
})
