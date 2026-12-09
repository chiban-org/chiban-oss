import { and, inArray } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications } from '@/db/schema'
import { disclosedSql } from '@/features/disclosure/disclosedSql'
import type { StatePack } from '@/features/packs/schema'
import type { TestDb } from '@/test/db'
import { XX_RECORDS_ACT_3 } from '@/test/packs/xx/disclosure'
import { XX_SEQRA_PACK, XX_SEQRA_WITHDRAWN } from '@/test/packs/xx/projectCase'
import { submitPanelForm } from '@/test/panelForm'
import {
  dropAfterEach,
  finalityWorld as fw,
  projectCaseRef,
  underPack,
  underReview,
} from '@/test/projectFinalityFixtures'

const PUBLIC_UNTIL_WITHDRAWN: StatePack = {
  ...XX_SEQRA_PACK,
  manifest: {
    ...XX_SEQRA_PACK.manifest,
    disclosure: [
      {
        caseKind: 'application',
        disclosable: { fact: 'event', event: XX_SEQRA_WITHDRAWN, occurred: false },
        citation: XX_RECORDS_ACT_3,
      },
    ],
  },
}

const db = (): TestDb['db'] => fw.handle.db

const at = (s: string) => new Date(`${s}T16:00:00Z`)

async function move(transitionKey: string, on: string) {
  const ref = await projectCaseRef()
  if (ref === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no project case')
  expect(
    await submitPanelForm(db(), fw.world.staff, ref, transitionKey, { acted_on: on }, at(on)),
  ).toMatchObject({ ok: true })
}

async function storedDisclosed(ids: string[]): Promise<string[]> {
  const rows = await db()
    .select({ id: applications.id })
    .from(applications)
    .where(and(inArray(applications.id, ids), disclosedSql('application', applications.id)))
  return rows.map((r) => r.id)
}

dropAfterEach()

describe('an event a project delivers to its member', () => {
  underPack(PUBLIC_UNTIL_WITHDRAWN)

  it('refreshes the stored disclosure of the member it reaches', async () => {
    const variance = await underReview(fw.world.zbaTypeKey)
    await move('complete_review', '2027-04-01')
    expect(await storedDisclosed([variance])).toEqual([variance])
    await move('withdraw_review', '2027-04-10')
    expect(await storedDisclosed([variance])).toEqual([])
  })
})
