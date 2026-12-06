import { Check } from '@/components/config/primitives'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type { Lifecycle } from '@/features/packs/schema/lifecycle'
import { directIssueSwitchOf, switchKeysOf } from '@/features/workflow/lifecycleSwitches'

type Workflow = ApplicationTypeBody['workflow']

export interface PackSwitch {
  key: string
  label: string
  default: boolean
}

export function WorkflowSwitches({
  lifecycle,
  packSwitches,
  workflow,
  directIssueAllowed,
  onChange,
}: {
  lifecycle: Lifecycle
  packSwitches: readonly PackSwitch[]
  workflow: Workflow
  directIssueAllowed: boolean
  onChange: (next: Workflow) => void
}) {
  const used = switchKeysOf(lifecycle)
  const directIssue = directIssueSwitchOf(lifecycle)
  return (
    <>
      {packSwitches
        .filter((s) => used.includes(s.key))
        .map((s) => (
          <Check
            key={s.key}
            label={s.label}
            checked={workflow.switches?.[s.key] ?? s.default}
            onChange={(checked) =>
              onChange({
                ...workflow,
                switches: { ...workflow.switches, [s.key]: checked },
                ...(s.key === directIssue
                  ? { allowsDirectIssue: checked && directIssueAllowed }
                  : {}),
              })
            }
          />
        ))}
    </>
  )
}
