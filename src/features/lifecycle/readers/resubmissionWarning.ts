import { and, eq, isNotNull, ne } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { applications, projects } from '@/db/schema'
import type { ApplicationContext } from '@/features/applications/context'
import { resubmissionWarningText } from '@/features/applications/resubmissionWarning'
import { evaluateCondition, loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { pinnedLifecycle, transitionOf } from '@/features/lifecycle/pinnedLifecycle'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { loadPack } from '@/features/packs/loadPack'
import type { OnlyWhen } from '@/features/packs/schema/factConditions'
import { addMonthsClamped, type CivilDate, compareCivil } from '@/types/civilDate'

interface BarSpec {
  outcomes: string[]
  months: number
  appliesWhen?: OnlyWhen
  citation: { label: string; url: string }
}

const NEVER_ABORTED = new AbortController().signal

function barOf(effects: readonly Record<string, unknown>[] | undefined): BarSpec | null {
  const found = effects?.find((e) => e.type === 'resubmission_bar')
  return found === undefined ? null : (found as unknown as BarSpec)
}

async function operativeDenial(
  db: DbOrTx,
  other: { id: string; lifecycleKey: string; lifecycleVersion: number },
): Promise<{ effectiveOn: CivilDate; bar: BarSpec; outcome: string | null } | null> {
  const lifecycle = pinnedLifecycle(loadPack(), other.lifecycleKey, other.lifecycleVersion)
  const rows = await caseTransitionsFor(db, { kind: 'application', id: other.id })
  const barred = rows
    .filter((t) => t.supersededBy === null && t.supersededAt === null)
    .flatMap((t) => {
      const bar = barOf(transitionOf(lifecycle, t.transitionKey)?.effects)
      return bar === null ? [] : [{ row: t, bar }]
    })
  const latest = barred.reduce<(typeof barred)[number] | null>((best, c) => {
    if (best === null) return c
    const later =
      compareCivil(c.row.effectiveOn as CivilDate, best.row.effectiveOn as CivilDate) === 1 ||
      (c.row.effectiveOn === best.row.effectiveOn && c.row.seq > best.row.seq)
    return later ? c : best
  }, null)
  return latest === null
    ? null
    : {
        effectiveOn: latest.row.effectiveOn as CivilDate,
        bar: latest.bar,
        outcome: latest.row.outcome,
      }
}

export async function runnerResubmissionWarning(
  db: DbOrTx,
  app: ApplicationContext,
): Promise<string | null> {
  if (app.lifecycleKey === null || app.receivedDate === null) return null
  const [project] = await db
    .select({ parcelId: projects.parcelId })
    .from(projects)
    .where(eq(projects.id, app.projectId))
  if (project === undefined) return null
  const others = await db
    .select({
      id: applications.id,
      number: applications.number,
      lifecycleKey: applications.lifecycleKey,
      lifecycleVersion: applications.lifecycleVersion,
    })
    .from(applications)
    .innerJoin(projects, eq(projects.id, applications.projectId))
    .where(
      and(
        eq(projects.parcelId, project.parcelId),
        eq(applications.lifecycleKey, app.lifecycleKey),
        ne(applications.id, app.id),
        isNotNull(applications.lifecycleVersion),
      ),
    )
  const ctx = await loadFactContext(db, { kind: 'application', id: app.id }, NEVER_ABORTED)
  const received = app.receivedDate
  const hits: { number: string; decidedOn: CivilDate; months: number; label: string }[] = []
  for (const other of others) {
    if (other.lifecycleKey === null || other.lifecycleVersion === null) continue
    const denial = await operativeDenial(db, {
      id: other.id,
      lifecycleKey: other.lifecycleKey,
      lifecycleVersion: other.lifecycleVersion,
    })
    if (denial === null || denial.outcome === null) continue
    const { bar } = denial
    const applies = bar.appliesWhen === undefined || evaluateCondition(ctx, bar.appliesWhen)
    const within =
      compareCivil(denial.effectiveOn, addMonthsClamped(received, -bar.months)) !== -1 &&
      compareCivil(denial.effectiveOn, received) !== 1
    if (applies && within && bar.outcomes.includes(denial.outcome)) {
      hits.push({
        number: other.number,
        decidedOn: denial.effectiveOn,
        months: bar.months,
        label: bar.citation.label,
      })
    }
  }
  const latest = hits.sort((a, b) => compareCivil(b.decidedOn, a.decidedOn)).at(0)
  if (latest === undefined) return null
  const bar = { months: latest.months, citation: { label: latest.label, url: '' } }
  return resubmissionWarningText(
    bar,
    { label: app.typeBody.label },
    {
      number: latest.number,
      decidedOn: latest.decidedOn,
    },
  )
}
