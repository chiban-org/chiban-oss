import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { classificationSpec } from '@/features/abutters/draft'
import { recipientResolver } from '@/features/abutters/resolution'
import { loadApplicationContext } from '@/features/applications/context'
import {
  type MunicipalityRelation,
  setApplicationMunicipalities,
} from '@/features/boards/applicationMunicipalities'
import { recordBoardRegionalImpact } from '@/features/boards/regionalImpact'
import { regionalImpactDetermination } from '@/features/determinations/declared'
import type { ScenarioBoardCase } from '@/features/packs/schema'
import { issueListWithRecipients } from '@/test/noticeFixtures'
import { atSuiteTime } from '@/test/packSuite/clock'
import { recordScenarioDeterminations } from '@/test/packSuite/determinations'
import type { SuiteWorld } from '@/test/packSuite/world'
import '@/features/packs/registryAbutters'

const signal = new AbortController().signal

export interface ResolvedSource {
  readonly affectedMunicipalityKeys: readonly string[]
  readonly listedMunicipalities: readonly {
    readonly key: string
    readonly relation: MunicipalityRelation
  }[]
}

export async function determineAndIssueResolved(
  db: Db,
  world: SuiteWorld,
  applicationId: string,
  c: ScenarioBoardCase,
  source: ResolvedSource,
): Promise<void> {
  const now = atSuiteTime(c.receivedOn)
  const regionalKey = regionalImpactDetermination()?.key
  const regional = c.determinations.find((determination) => determination.key === regionalKey)
  if (regional !== undefined) {
    if (regional.answer !== 'yes' && regional.answer !== 'no') {
      throw new AppError(ErrorIds.DB_INVARIANT, `unsupported answer ${regional.answer}`)
    }
    const recorded = await recordBoardRegionalImpact(
      db,
      world.staff,
      {
        applicationId,
        determination: regional.answer,
        municipalityKeys: [...source.affectedMunicipalityKeys],
      },
      signal,
      now,
    )
    if (!recorded.ok) {
      throw new AppError(ErrorIds.DB_INVARIANT, `regional impact: ${recorded.error}`)
    }
  }
  await recordScenarioDeterminations(
    db,
    world,
    applicationId,
    c.determinations.filter((determination) => determination.key !== regionalKey),
    c.receivedOn,
  )
  if (source.listedMunicipalities.length > 0) {
    const listed = await setApplicationMunicipalities(
      db,
      world.staff,
      {
        applicationId,
        municipalities: source.listedMunicipalities.map((each) => ({ ...each })),
      },
      signal,
    )
    if (!listed.ok) throw new AppError(ErrorIds.DB_INVARIANT, `municipalities: ${listed.error}`)
  }
  const app = await loadApplicationContext(db, applicationId, signal)
  const spec = classificationSpec(app?.typeBody.classification)
  if (spec === null) throw new AppError(ErrorIds.DB_INVARIANT, 'the case has no recipient rules')
  const output = await db.transaction((tx) =>
    recipientResolver(spec.resolverKey).resolve(
      tx,
      {
        applicationId,
        candidates: [],
        roles: spec.roles,
        conditionalRoles: spec.conditionalRoles,
        now,
      },
      signal,
    ),
  )
  await issueListWithRecipients(db, world, applicationId, output.recipients, c.receivedOn)
}
