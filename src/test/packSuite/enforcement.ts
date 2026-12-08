import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { enforcementCases, users } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { type CaseDetail, loadCaseDetail } from '@/features/enforcement/caseDetail'
import { EVERY_CASE_ABILITY, nextStepText } from '@/features/enforcement/caseNextStep'
import { listCaseQueue } from '@/features/enforcement/caseQueue'
import { moveEnforcementCase, openEnforcementCase } from '@/features/enforcement/cases'
import { recordFinding } from '@/features/enforcement/findings'
import { planCaseWork } from '@/features/enforcement/workPlan'
import type {
  ProvisionKindOfCase,
  ScenarioCitationCase,
  ScenarioEnforcementCase,
} from '@/features/packs/schema'
import { type EnforcementWorld, FIXTURE_NOW } from '@/test/enforcementFixtures'
import { downloadObject } from '@/test/objectBytes'
import { citationPath } from '@/test/packSuite/citationPath'
import { atSuiteTime } from '@/test/packSuite/clock'
import { curePath } from '@/test/packSuite/enforcementCurePath'
import { must } from '@/test/packSuite/enforcementMust'
import { orderPath } from '@/test/packSuite/enforcementOrderPath'
import { type PinSection, renderPin } from '@/test/packSuite/pins'
import { exposureRows, planRows } from '@/test/packSuite/renderCases'
import type { SuiteWorld } from '@/test/packSuite/world'
import { staffActor } from '@/test/parcels'
import { pdfWording } from '@/test/pdfWording'
import { staffWith } from '@/test/staffUsers'
import type { CivilDate } from '@/types/civilDate'

export { must } from '@/test/packSuite/enforcementMust'
export { exposureRows, planRows } from '@/test/packSuite/renderCases'

const OFFICER_NAME = 'Ira Inspector'
const signal = new AbortController().signal

export async function enforcementWorldOf(db: Db, world: SuiteWorld): Promise<EnforcementWorld> {
  await db.update(users).set({ displayName: OFFICER_NAME }).where(eq(users.id, world.staff.userId))
  return {
    staff: world.staff,
    admin: world.admin,
    inspector: await staffWith(db, ['inspector']),
    finance: await staffActor(db, 'finance'),
  }
}

async function foundCase(
  db: Db,
  actor: Actor,
  provisionKind: ProvisionKindOfCase,
): Promise<string> {
  const { caseId } = must(
    await openEnforcementCase(db, actor, { locationText: '14 Birch Lane' }, signal, FIXTURE_NOW),
    'open case',
  )
  must(
    await moveEnforcementCase(
      db,
      actor,
      { caseId, purpose: 'investigate', expectedRowVersion: 1 },
      signal,
      FIXTURE_NOW,
    ),
    'investigate',
  )
  must(
    await recordFinding(
      db,
      actor,
      {
        caseId,
        provisionKind,
        provisionRef: 'Zoning Ordinance Section 4.2',
        facts: 'Trees were cut inside the shoreland strip.',
        inspectionDate: '2027-02-20',
      },
      signal,
      FIXTURE_NOW,
    ),
    'finding',
  )
  return caseId
}

export async function detailOn(db: Db, actor: Actor, caseId: string, today: CivilDate) {
  return must(await loadCaseDetail(db, actor, caseId, today, signal), 'case detail')
}

export function planOf(detail: CaseDetail) {
  return planCaseWork(detail, { abilities: EVERY_CASE_ABILITY, responsible: null })
}

export async function queueAsk(
  db: Db,
  actor: Actor,
  caseId: string,
  today: CivilDate,
): Promise<string[]> {
  const queue = await listCaseQueue(db, actor, { filters: {}, limit: 50, offset: 0 }, today, signal)
  const row = queue.rows.find((candidate) => candidate.caseId === caseId)
  if (row === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'case not in the queue')
  return [row.nextStep === null ? 'none' : nextStepText(row.nextStep)]
}

async function beforeSection(
  db: Db,
  actor: Actor,
  caseId: string,
  today: CivilDate,
): Promise<PinSection[]> {
  const detail = await detailOn(db, actor, caseId, today)
  return [
    {
      title: 'Before the procedure',
      rows: [
        ...exposureRows(detail),
        ...planRows(planOf(detail)),
        ['Queue', ...(await queueAsk(db, actor, caseId, today))],
      ],
      ordered: true,
    },
  ]
}

async function documentRows(db: Db, world: SuiteWorld, documentId: string | null) {
  if (documentId === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no stored document')
  const text = await pdfWording(await downloadObject(db, world.store, documentId))
  return text.split('\n').map((line) => [line])
}

interface Drive {
  readonly db: Db
  readonly world: SuiteWorld
  readonly enforcement: EnforcementWorld
  readonly c: ScenarioEnforcementCase
}

function isCitationCase(c: ScenarioEnforcementCase): c is ScenarioCitationCase {
  return c.procedure.kind === 'citation'
}

async function pathOf(
  drive: Drive,
  caseId: string,
): Promise<{
  caseId: string
  heading: string
  documentId: string | null
  finalOrderDocumentId: string | null
  steps: PinSection[]
}> {
  const { c } = drive
  const steps: PinSection[] = []
  if (isCitationCase(c)) {
    const findingId = (
      await detailOn(drive.db, drive.world.staff, caseId, c.planDates[0] as CivilDate)
    ).findings[0]?.id
    if (findingId === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no finding to cite')
    const snapshot = async (title: string, on: CivilDate) => {
      const detail = await detailOn(drive.db, drive.world.staff, caseId, on)
      steps.push({ title, rows: planRows(planOf(detail)), ordered: true })
    }
    const path = await citationPath(
      { ...drive, planDates: c.planDates, provisionKind: c.provisionKind, snapshot },
      c.procedure.branch,
      caseId,
      findingId,
    )
    return { ...path, steps }
  }
  const paths = {
    ...drive,
    detail: (id: string) => detailOn(drive.db, drive.world.staff, id, c.planDates[0] as CivilDate),
  }
  const path =
    c.procedure.kind === 'order'
      ? await orderPath(paths, c.procedure.judgment, c.provisionKind)
      : await curePath(paths, c.procedure.ruleKey, caseId)
  return { ...path, finalOrderDocumentId: null, steps }
}

export async function enforcementPin(
  db: Db,
  world: SuiteWorld,
  c: ScenarioEnforcementCase,
): Promise<string> {
  const first = c.planDates[0]
  if (first === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no plan dates')
  atSuiteTime(first)
  const existing = await db.select({ id: enforcementCases.id }).from(enforcementCases).limit(1)
  if (existing.length > 0) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'enforcement pins need a database with no case')
  }
  const enforcement = await enforcementWorldOf(db, world)
  const drive = { db, world, enforcement, c }
  const beforeId = await foundCase(db, world.staff, c.provisionKind)
  const sections = await beforeSection(db, world.staff, beforeId, first)
  const path = await pathOf(drive, beforeId)
  sections.push({
    title: path.heading,
    rows: await documentRows(db, world, path.documentId),
    ordered: true,
  })
  if (path.finalOrderDocumentId !== null) {
    sections.push({
      title: 'Final order',
      rows: await documentRows(db, world, path.finalOrderDocumentId),
      ordered: true,
    })
  }
  sections.push(...path.steps)
  for (const date of [...c.planDates].sort()) {
    const detail = await detailOn(db, world.staff, path.caseId, date)
    sections.push({
      title: `Plan on ${date}`,
      rows: [...planRows(planOf(detail)), ...exposureRows(detail)],
      ordered: true,
    })
  }
  return renderPin(sections)
}
