import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { EditorContextProvider } from '@/components/config/EditorContextProvider'
import { LocalOptionsEditor } from '@/components/config/LocalOptionsEditor'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { editorContext } from '@/features/config/editorContext'
import { configKindDescription, configKindLabel } from '@/features/config/kindLabels'
import { publishConfig } from '@/features/config/publish'
import { fieldErrorsFor } from '@/features/config/publishErrors'
import { saveDraft } from '@/features/config/store'
import { listCounterTypes } from '@/features/counter/directIssueTypes'
import { evaluateGates } from '@/features/gates/evaluateGates'
import type { LocalOptionsBody } from '@/features/localOptions/schema'
import { listPortalTypes } from '@/features/portal/drafts'
import { atSuiteTime } from '@/test/packSuite/clock'
import type {
  LocalOptionCase,
  ProgramFixture,
  SettingsAttempt,
} from '@/test/packSuite/localOptionsCases'
import { type PinSection, renderPin } from '@/test/packSuite/pins'
import { clockRows } from '@/test/packSuite/renderApplication'
import { type SuiteWorld, submitScenario } from '@/test/packSuite/world'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const date = (iso: string): CivilDate => iso as CivilDate

const FILED_ON = date('2027-03-02')
const CHANGED_ON = date('2027-03-09')

function programBody(program: ProgramFixture): LocalOptionsBody {
  return {
    key: 'default',
    values: { building_permits: program.permitsEnabled, building_code_choice: program.codeChoice },
    facts: { residents: program.residents },
  }
}

function visibleLines(html: string): string[] {
  return html
    .replace(/<button[^>]*aria-checked="(true|false)"[^>]*>.*?<\/button>/g, (_, on: string) =>
      on === 'true' ? '\nChecked: yes\n' : '\nChecked: no\n',
    )
    .replace(/<option[^>]*selected=""[^>]*>/g, '<option>(chosen) ')
    .replace(/<input type="number"[^>]*\/>/g, (input) => {
      const value = /value="(\d+)"/.exec(input)?.[1]
      return `\nValue entered: ${value ?? 'none'}\n`
    })
    .replace(/<\/(label|option|p|span|div|legend|h\d)>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replaceAll('&amp;', '&')
    .replaceAll('&#x27;', "'")
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
}

function editorLines(program: ProgramFixture): string[] {
  const html = renderToStaticMarkup(
    createElement(EditorContextProvider, {
      value: editorContext(),
      children: createElement(LocalOptionsEditor, {
        body: programBody(program),
        onChange: () => undefined,
        errors: {},
      }),
    }),
  )
  return visibleLines(html)
}

async function publishProgram(db: Db, world: SuiteWorld, program: ProgramFixture) {
  const saved = await saveDraft(
    db,
    world.admin,
    { kind: 'local_options', key: 'default', body: programBody(program) },
    signal,
  )
  if (!saved.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'local options draft failed')
  return await publishConfig(db, world.admin, saved.value.versionId, signal)
}

async function mustPublish(db: Db, world: SuiteWorld, program: ProgramFixture): Promise<void> {
  const published = await publishProgram(db, world, program)
  if (!published.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, `program: ${JSON.stringify(published.error)}`)
  }
}

export async function settingsPin(
  db: Db,
  world: SuiteWorld,
  plan: { settingsAttempts: readonly SettingsAttempt[]; settingsShown: readonly ProgramFixture[] },
): Promise<string> {
  const sections: PinSection[] = [
    {
      title: 'Settings entry',
      rows: [[configKindLabel('local_options')], [configKindDescription('local_options')]],
    },
  ]
  for (const [index, program] of plan.settingsShown.entries()) {
    sections.push({
      title: `Editor view ${index + 1}`,
      rows: editorLines(program).map((line) => [line]),
      ordered: true,
    })
  }
  const attempts: string[][] = []
  for (const attempt of plan.settingsAttempts) {
    const published = await publishProgram(db, world, attempt.program)
    attempts.push([
      attempt.label,
      published.ok
        ? 'published'
        : typeof published.error === 'string'
          ? published.error
          : Object.values(fieldErrorsFor(published.error)).join(' '),
    ])
  }
  sections.push({ title: 'Publishing', rows: attempts })
  return renderPin(sections)
}

async function applicationRows(
  db: Db,
  world: SuiteWorld,
  applicationId: string,
  on: CivilDate,
): Promise<string[][]> {
  const now = atSuiteTime(on)
  const app = await loadApplicationContext(db, applicationId, signal)
  if (app === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no application')
  const gates = await db.transaction((tx) => evaluateGates(tx, app, 'active', on, signal))
  const staff = await getStaffApplicationView(db, world.staff, applicationId, now, signal)
  if (staff === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no staff view')
  return [
    ...gates.map((gate) => [
      'Gate before issuing',
      gate.label,
      gate.citation?.label ?? 'none',
      gate.effective,
    ]),
    ['Code edition record shown', staff.codeEditionApplies ? 'yes' : 'no'],
    ...clockRows(staff.clocks).map((row) => ['Clock', ...row]),
  ]
}

async function offered(db: Db): Promise<string[][]> {
  const portal = await listPortalTypes(db, signal)
  const counter = await listCounterTypes(db, signal)
  return [
    ...portal.map((type) => ['Portal', type.label]),
    ...[...counter.issueToday, ...counter.takeForReview].map((type) => ['Counter', type.label]),
  ]
}

export async function localOptionPin(
  db: Db,
  world: SuiteWorld,
  each: LocalOptionCase,
): Promise<string> {
  const { typeKey, values } = world.suite.scenarios.intake
  await mustPublish(db, world, each.filedUnder)
  const before = await submitScenario(db, world, { typeKey, receivedOn: FILED_ON, values })
  const sections: PinSection[] = [
    {
      title: 'Filed under',
      rows: editorLines(each.filedUnder).map((line) => [line]),
      ordered: true,
    },
    { title: 'Offered before the change', rows: await offered(db) },
    {
      title: 'Application filed before the change, at filing',
      rows: await applicationRows(db, world, before, FILED_ON),
    },
  ]
  await mustPublish(db, world, each.changedTo)
  sections.push(
    { title: 'Changed to', rows: editorLines(each.changedTo).map((line) => [line]), ordered: true },
    { title: 'Offered after the change', rows: await offered(db) },
    {
      title: 'Application filed before the change, after it',
      rows: await applicationRows(db, world, before, CHANGED_ON),
    },
  )
  if (each.changedTo.permitsEnabled) {
    const after = await submitScenario(db, world, { typeKey, receivedOn: CHANGED_ON, values })
    sections.push({
      title: 'Application filed after the change',
      rows: await applicationRows(db, world, after, CHANGED_ON),
    })
  }
  return renderPin(sections)
}
