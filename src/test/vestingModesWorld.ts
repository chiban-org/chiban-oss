import { and, eq } from 'drizzle-orm'
import { expect } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { configVersions } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { attestationHash, submitApplication } from '@/features/applications/submitApplication'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { StatePack } from '@/features/packs/schema'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { appTypeBody, FORM_BODY, saveAndPublish } from '@/test/configFixtures'
import { XX_MODE_KEYS, XX_MODE_MOVES } from '@/test/packs/xx/vestingModes'
import { postAction, submitPanelForm } from '@/test/panelForm'
import { setupVestingWorld, VESTING_FEES } from '@/test/vestingWorld'

const signal = new AbortController().signal

export const DEVELOPMENT_TYPE = 'XD'
export const DEVELOPMENT_FEES = 'xx-development-fees'
const DEVELOPMENT_FORM = 'xx-development-form'

export interface FeeLineSpec {
  code: string
  cents?: number
  perUnitCents?: number
  due?: 'at_intake' | 'at_approval'
}

function feeBody(key: string, lines: readonly FeeLineSpec[]) {
  return {
    key,
    lines: lines.map((l) => ({
      code: l.code,
      label: `${l.code} fee`,
      due: l.due ?? (l.perUnitCents === undefined ? 'at_intake' : 'at_approval'),
      expr:
        l.perUnitCents === undefined
          ? { op: 'flat', cents: l.cents ?? 0 }
          : {
              op: 'per_unit',
              source: { kind: 'count_of', what: 'dwelling_units' },
              centsPerUnit: l.perUnitCents,
            },
    })),
  }
}

const ref = (id: string): CaseRef => ({ kind: 'application', id })

export async function setupVestingModesWorld(db: Db, pack: StatePack) {
  const v = await setupVestingWorld(db, pack)
  const { world } = v

  async function publishFees(
    key: string,
    lines: readonly FeeLineSpec[],
    day: string,
    effectiveOn: string,
  ): Promise<string> {
    const { publishAction } = await import('@/app/(staff)/staff/settings/actions')
    const published = await postAction(
      db,
      world.admin,
      publishAction,
      { kind: 'fee_schedule', key, body: JSON.stringify(feeBody(key, lines)), effectiveOn },
      at(day),
    )
    expect(published).toMatchObject({ ok: true })
    const [row] = await db
      .select({ id: configVersions.id })
      .from(configVersions)
      .where(
        and(
          eq(configVersions.kind, 'fee_schedule'),
          eq(configVersions.key, key),
          eq(configVersions.status, 'published'),
        ),
      )
    return row?.id ?? ''
  }

  await publishFees(
    DEVELOPMENT_FEES,
    [{ code: 'units', perUnitCents: 1000 }],
    '2027-01-05',
    '2027-01-05',
  )
  await saveAndPublish(db, world.admin, 'form', DEVELOPMENT_FORM, {
    ...FORM_BODY,
    key: DEVELOPMENT_FORM,
    fields: [
      ...FORM_BODY.fields,
      {
        key: XX_MODE_KEYS.quantityField,
        label: 'Dwelling units',
        type: 'integer',
        required: false,
        fact: 'dwellingUnits',
      },
    ],
  })
  const classification = pack.manifest.classifications.find((c) => c.key === 'xx.building_permit')
  await saveAndPublish(
    db,
    world.admin,
    'application_type',
    DEVELOPMENT_TYPE,
    appTypeBody({
      key: DEVELOPMENT_TYPE,
      prefix: DEVELOPMENT_TYPE,
      classification: 'xx.building_permit',
      formKey: DEVELOPMENT_FORM,
      feeScheduleKey: DEVELOPMENT_FEES,
      bindings: classification?.mandatoryRuleKeys ?? [],
      workflow: { substeps: [], closesOn: 'issuance', reviewRequired: false },
    }),
  )

  async function recordUnits(id: string, units: number, day: string) {
    const moved = await submitPanelForm(
      db,
      world.staff,
      ref(id),
      XX_MODE_MOVES.approveDevelopment,
      {
        outcome: 'approved',
        voted_on: day,
        motion: 'Approve the development',
        [XX_MODE_KEYS.quantityField]: String(units),
      },
      at(day),
    )
    expect(moved).toMatchObject({ ok: true })
  }

  async function fileDevelopment(units: number, day: string): Promise<string> {
    const made = await makeApplication(db, world, {}, at(day), DEVELOPMENT_TYPE)
    const id = made.applicationId
    const app = await loadApplicationContext(db, id, signal)
    const filed = await submitApplication(
      db,
      world.applicant,
      {
        applicationId: id,
        values: { classification: 'residential', [XX_MODE_KEYS.quantityField]: units },
        attestation: { statementSha256: attestationHash(app?.typeBody.attestationText ?? '') },
      },
      signal,
      at(day),
    )
    if (!filed.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'development filing failed')
    await recordUnits(id, units, day)
    return id
  }

  async function amendUnits(id: string, units: number, day: string): Promise<string> {
    const { amendApplicationAction } = await import(
      '@/app/(staff)/staff/applications/[applicationId]/amendActions'
    )
    const amended = await postAction(
      db,
      world.staff,
      amendApplicationAction,
      {
        applicationId: id,
        values: JSON.stringify({
          classification: 'residential',
          [XX_MODE_KEYS.quantityField]: units,
        }),
      },
      at(day),
    )
    expect(amended).toMatchObject({ ok: true })
    return id
  }

  async function staffMove(id: string, transition: string, day: string) {
    const moved = await submitPanelForm(
      db,
      world.staff,
      ref(id),
      transition,
      { acted_on: day },
      at(day),
    )
    expect(moved).toMatchObject({ ok: true })
  }

  return {
    ...v,
    publishFees,
    fileDevelopment,
    amendUnits,
    staffMove,
    recordUnits,
    vestingFees: VESTING_FEES,
  }
}
