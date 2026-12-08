import type { Lifecycle, StatePack } from '@/features/packs/schema'

export const TODAYS_INSPECTION_LABELS = {
  requested: 'Requested',
  scheduled: 'Scheduled',
  passed: 'Passed',
  failed: 'Failed',
  cancelled: 'Cancelled',
}

export const TODAYS_INSPECTION_EDGES = [
  'requested>cancelled:cancel',
  'requested>cancelled:cancel_for_permit',
  'requested>scheduled:book',
  'scheduled>cancelled:cancel',
  'scheduled>cancelled:cancel_for_permit',
  'scheduled>failed:record_result',
  'scheduled>passed:record_result',
  'scheduled>scheduled:book',
]

export function inspectionLifecycleOf(pack: StatePack): Lifecycle | undefined {
  return (pack.manifest.lifecycles ?? []).find((l) => l.caseKind === 'inspection')
}

export function inspectionShape(lifecycle: Lifecycle) {
  const edges = lifecycle.transitions.flatMap((t) =>
    [t.from]
      .flat()
      .map(
        (from) =>
          `${from}>${typeof t.to === 'string' ? t.to : JSON.stringify(t.to)}:${t.purpose ?? ''}`,
      ),
  )
  return {
    initial: lifecycle.initial,
    labels: Object.fromEntries(lifecycle.states.map((s) => [s.key, s.label])),
    edges: edges.sort(),
  }
}
