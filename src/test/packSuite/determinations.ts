import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { recordRegionalImpactDetermination } from '@/features/building/regionalImpact'
import {
  packDeterminations,
  proximityDetermination,
  regionalImpactDetermination,
  supplierDetermination,
} from '@/features/determinations/declared'
import { recordDetermination } from '@/features/determinations/record'
import type { ScenarioDetermination } from '@/features/packs/schema'
import { recordDesProximity } from '@/test/noticeFixtures'
import { atSuiteTime } from '@/test/packSuite/clock'
import type { SuiteWorld } from '@/test/packSuite/world'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

const REGIONAL_ANSWERS = ['yes', 'no', 'previously_determined'] as const
const DES_ANSWERS = ['within_500ft', 'not_within', 'not_applicable'] as const

function answerOf<T extends string>(
  determination: ScenarioDetermination,
  allowed: readonly T[],
): T {
  const found = allowed.find((answer) => answer === determination.answer)
  if (found === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, `unknown answer ${determination.answer}`, {
      key: determination.key,
    })
  }
  return found
}

export async function recordScenarioDeterminations(
  db: Db,
  world: SuiteWorld,
  applicationId: string,
  determinations: readonly ScenarioDetermination[],
  on: CivilDate,
): Promise<void> {
  for (const determination of determinations) {
    if (determination.key === regionalImpactDetermination()?.key) {
      const answer = answerOf(determination, REGIONAL_ANSWERS)
      const recorded = await recordRegionalImpactDetermination(
        db,
        world.staff,
        {
          applicationId,
          determination: answer,
          ...(answer === 'previously_determined' ? { previousBoardRef: 'Fixture board ref' } : {}),
          determinedOn: on,
        },
        signal,
      )
      if (!recorded.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'regional impact failed')
    } else if (determination.key === proximityDetermination()?.determination.key) {
      await recordDesProximity(db, world, applicationId, answerOf(determination, DES_ANSWERS), on)
    } else if (determination.key === supplierDetermination()?.key) {
      const recorded = await recordDetermination(
        db,
        world.staff,
        {
          applicationId,
          key: determination.key,
          answer: determination.answer,
          reason: '',
          supplierKey: determination.supplierKey,
        },
        signal,
        atSuiteTime(on),
      )
      if (!recorded.ok) {
        throw new AppError(ErrorIds.DB_INVARIANT, `source water failed: ${recorded.error}`)
      }
    } else if (packDeterminations().some((declared) => declared.key === determination.key)) {
      const recorded = await recordDetermination(
        db,
        world.staff,
        {
          applicationId,
          key: determination.key,
          answer: determination.answer,
          reason: '',
          supplierKey: determination.supplierKey,
        },
        signal,
        atSuiteTime(on),
      )
      if (!recorded.ok) {
        throw new AppError(ErrorIds.DB_INVARIANT, `${determination.key} failed: ${recorded.error}`)
      }
    } else {
      throw new AppError(ErrorIds.DB_INVARIANT, `unknown determination ${determination.key}`)
    }
  }
}
