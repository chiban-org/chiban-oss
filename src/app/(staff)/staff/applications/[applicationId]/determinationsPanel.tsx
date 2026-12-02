import { DeterminationForm } from '@/components/staff/DeterminationForm'
import type { StandaloneDeterminations } from '@/features/determinations/standaloneForms'

export function DeterminationsPanel({ data }: { data: StandaloneDeterminations }) {
  return (
    <section aria-label="Determinations" id="determinations">
      <h2>Determinations</h2>
      {data.determinations.map((view) => (
        <div key={view.key}>
          <p>{view.recordedText ?? view.missingText}</p>
          {data.canDetermine ? (
            <DeterminationForm view={view} applicationId={data.applicationId} />
          ) : null}
        </div>
      ))}
    </section>
  )
}
