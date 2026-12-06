import { Check, Input, RowButton, rowKey } from '@/components/config/primitives'
import { Legend } from '@/components/ui/legend'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'

type Workflow = ApplicationTypeBody['workflow']
export type Substep = Workflow['substeps'][number]

export interface StateRow {
  key: string
  label: string
  optional: boolean
}

function slug(label: string): string {
  return label
    .trim()
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '_')
    .replaceAll(/^_+|_+$/g, '')
}

function move(substeps: Substep[], from: number, to: number): Substep[] {
  const next = [...substeps]
  const [item] = next.splice(from, 1)
  if (item !== undefined) next.splice(to, 0, item)
  return next
}

function StateOptions({
  row,
  workflow,
  onChange,
}: {
  row: StateRow
  workflow: Workflow
  onChange: (next: Workflow) => void
}) {
  const { optionalStates, localNames } = workflow
  const rest = (record: Record<string, unknown> | undefined) =>
    Object.fromEntries(Object.entries(record ?? {}).filter(([key]) => key !== row.key))
  return (
    <>
      <Input
        label={`Name for ${row.label} in this town`}
        value={localNames?.[row.key] ?? ''}
        onChange={(e) => {
          const next = { ...(rest(localNames) as Record<string, string>) }
          if (e.target.value !== '') next[row.key] = e.target.value
          const { localNames: _dropped, ...others } = workflow
          onChange(Object.keys(next).length === 0 ? others : { ...others, localNames: next })
        }}
      />
      {row.optional ? (
        <Check
          label={`Use the ${row.label} state`}
          checked={optionalStates?.[row.key] !== false}
          onChange={(checked) => {
            const next = { ...(rest(optionalStates) as Record<string, boolean>) }
            if (!checked) next[row.key] = false
            const { optionalStates: _dropped, ...others } = workflow
            onChange(Object.keys(next).length === 0 ? others : { ...others, optionalStates: next })
          }}
        />
      ) : null}
    </>
  )
}

export function StateSteps({
  row,
  workflow,
  onChange,
  issues,
  withOptions,
}: {
  row: StateRow
  workflow: Workflow
  onChange: (next: Workflow) => void
  issues: string[]
  withOptions: boolean
}) {
  const { substeps } = workflow
  const setSubsteps = (next: Substep[]) => onChange({ ...workflow, substeps: next })
  const own = substeps.map((s, index) => ({ s, index })).filter(({ s }) => s.state === row.key)
  return (
    <fieldset className="space-y-2 rounded-md border p-3">
      <Legend bordered>{row.label}</Legend>
      {withOptions ? <StateOptions row={row} workflow={workflow} onChange={onChange} /> : null}
      {own.map(({ s, index }, position) => (
        <Input
          key={rowKey(`${row.key}-step`, index)}
          label="Step name"
          value={s.label}
          onChange={(e) =>
            setSubsteps(
              substeps.map((x, n) =>
                n === index
                  ? { ...x, label: e.target.value, key: slug(e.target.value) || x.key }
                  : x,
              ),
            )
          }
          action={
            <div className="flex gap-2">
              <RowButton
                onClick={() =>
                  setSubsteps(move(substeps, index, own[position - 1]?.index ?? index))
                }
              >
                Move up
              </RowButton>
              <RowButton
                onClick={() =>
                  setSubsteps(move(substeps, index, own[position + 1]?.index ?? index))
                }
              >
                Move down
              </RowButton>
              <RowButton onClick={() => setSubsteps(substeps.filter((_, n) => n !== index))}>
                Remove
              </RowButton>
            </div>
          }
        />
      ))}
      <RowButton
        onClick={() =>
          setSubsteps([
            ...substeps,
            { state: row.key, key: `step_${substeps.length + 1}`, label: '' },
          ])
        }
      >
        Add a step
      </RowButton>
      {issues.map((text) => (
        <p key={text} role="alert" className="text-sm text-status-failed-fg">
          {text}
        </p>
      ))}
    </fieldset>
  )
}
