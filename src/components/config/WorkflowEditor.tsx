'use client'

import { useActionState, useState } from 'react'
import { CsrfField } from '@/components/CsrfField'
import { type DiscardOffer, PublishBar } from '@/components/config/PublishBar'
import { Check, FieldError, Input, Pick } from '@/components/config/primitives'
import { WorkflowPreview } from '@/components/config/WorkflowPreview'
import { type StateRow, StateSteps } from '@/components/config/WorkflowStates'
import { type PackSwitch, WorkflowSwitches } from '@/components/config/WorkflowSwitches'
import { Button } from '@/components/ui/button'
import { Legend } from '@/components/ui/legend'
import { RequiredNote } from '@/components/ui/required-mark'
import { useHydrated } from '@/components/useHydrated'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import { type CoreState, STATE_LABELS } from '@/features/applications/states'
import type { Lifecycle } from '@/features/packs/schema/lifecycle'
import { workflowIssueText } from '@/features/workflow/issueText'
import type { WorkflowPreview as Preview } from '@/features/workflow/previewWorkflow'
import { validateWorkflow } from '@/features/workflow/validateWorkflow'
import type { ActionResult } from '@/server/actionRunner'

export type PreviewActionResult =
  | { ok: true; message: string; preview: Preview }
  | { ok: false; error: string; fieldErrors?: Record<string, string> }

type Workflow = ApplicationTypeBody['workflow']

export interface WorkflowClassification {
  label: string
  directIssueAllowed: boolean
  requiredSubsteps: { state: string; key: string }[]
}

const EDITABLE: CoreState[] = ['draft', 'submitted', 'under_review', 'decided', 'issued']
const CORE_ROWS: StateRow[] = EDITABLE.map((key) => ({
  key,
  label: STATE_LABELS[key],
  optional: false,
}))

function rowsOf(lifecycle: Lifecycle | null): StateRow[] {
  if (lifecycle === null) return CORE_ROWS
  return lifecycle.states
    .filter((s) => s.terminal !== true)
    .map((s) => ({ key: s.key, label: s.label, optional: s.optional !== undefined }))
}

function defaultsOf(switches: readonly PackSwitch[]): Record<string, boolean> {
  return Object.fromEntries(switches.map((s) => [s.key, s.default]))
}
const CLOSES_ON = [
  ['final_inspection_passed', 'When the final inspection passes'],
  ['certificate_of_occupancy', 'When the certificate of occupancy is issued'],
  ['staff_closes', 'When staff close it'],
] as const

interface Props {
  typeKey: string
  initialBody: ApplicationTypeBody
  classification: WorkflowClassification
  lifecycle?: Lifecycle | null
  packSwitches?: readonly PackSwitch[]
  previewDeterminations: readonly { key: string; label: string }[]
  saveAction: (formData: FormData) => Promise<ActionResult>
  publishAction: (formData: FormData) => Promise<ActionResult>
  previewAction: (formData: FormData) => Promise<PreviewActionResult>
  discard?: DiscardOffer & { action: (formData: FormData) => Promise<ActionResult> }
}

export function WorkflowEditor({
  typeKey,
  initialBody,
  classification,
  lifecycle = null,
  packSwitches = [],
  previewDeterminations,
  saveAction,
  publishAction,
  previewAction,
  discard,
}: Props) {
  const [workflow, setWorkflow] = useState<Workflow>(initialBody.workflow)
  const [preview, setPreview] = useState<Preview | null>(null)
  const hydrated = useHydrated()
  const body = { ...initialBody, workflow }
  const [result, run, pending] = useActionState(
    async (_previous: ActionResult | PreviewActionResult | null, formData: FormData) => {
      const intent = formData.get('intent')
      if (intent === 'preview') {
        const shown = await previewAction(formData)
        if (shown.ok) setPreview(shown.preview)
        return shown
      }
      if (intent === 'discard' && discard !== undefined) return await discard.action(formData)
      return intent === 'publish' ? await publishAction(formData) : await saveAction(formData)
    },
    null,
  )
  const issues = validateWorkflow(workflow, classification, lifecycle, defaultsOf(packSwitches))
  const rows = rowsOf(lifecycle)
  const shown = rows.map((r) => r.key)
  const issueText = (state: string) =>
    issues.filter((i) => i.state === state).map((i) => workflowIssueText(i, lifecycle))
  const general = issues
    .filter((i) => i.state === undefined || !shown.includes(i.state))
    .map((i) => workflowIssueText(i, lifecycle))
  const fieldErrors = result !== null && !result.ok ? (result.fieldErrors ?? {}) : {}
  return (
    <form action={run} className="max-w-4xl space-y-4">
      <RequiredNote />
      <CsrfField />
      <input type="hidden" name="kind" value="application_type" />
      <input type="hidden" name="key" value={typeKey} />
      <input type="hidden" name="body" value={JSON.stringify(body)} />
      <p className="text-sm">{`Kind of proceeding: ${classification.label}`}</p>
      {rows.map((row) => (
        <StateSteps
          key={row.key}
          row={row}
          workflow={workflow}
          issues={issueText(row.key)}
          withOptions={lifecycle !== null}
          onChange={setWorkflow}
        />
      ))}
      {lifecycle === null ? (
        classification.directIssueAllowed ? (
          <Check
            label="Staff may issue directly at the counter"
            checked={workflow.allowsDirectIssue}
            onChange={(checked) => setWorkflow({ ...workflow, allowsDirectIssue: checked })}
          />
        ) : (
          <p className="text-sm">This kind of proceeding always goes through the board.</p>
        )
      ) : (
        <WorkflowSwitches
          lifecycle={lifecycle}
          packSwitches={packSwitches}
          workflow={workflow}
          directIssueAllowed={classification.directIssueAllowed}
          onChange={setWorkflow}
        />
      )}
      <Check
        label="A reviewer must sign off before the decision"
        checked={workflow.reviewRequired !== false}
        onChange={(checked) => setWorkflow({ ...workflow, reviewRequired: checked })}
      />
      <Pick
        label="Closes"
        value={workflow.closesOn}
        options={CLOSES_ON}
        onChange={(e) =>
          setWorkflow({ ...workflow, closesOn: e.target.value as Workflow['closesOn'] })
        }
      />
      {general.map((text) => (
        <p key={text} role="alert" className="text-sm text-status-failed-fg">
          {text}
        </p>
      ))}
      <fieldset className="flex flex-wrap items-end gap-3 rounded-md border p-3">
        <Legend bordered>Preview with a sample</Legend>
        <Input label="Received on" type="date" name="previewReceived" defaultValue="2027-03-24" />
        <Input label="Accepted on" type="date" name="previewAccepted" defaultValue="2027-04-14" />
        <Input label="Meeting on" type="date" name="previewMeeting" defaultValue="2027-04-14" />
        {previewDeterminations.map((d) => (
          <Check key={d.key} label={d.label} name="previewDeterminations" value={d.key} />
        ))}
      </fieldset>
      <FieldError errors={fieldErrors} name="workflow" />
      <FieldError errors={fieldErrors} name="_form" />
      <PublishBar
        pinned
        {...(discard === undefined ? {} : { discard })}
        disabled={pending || !hydrated}
        status={
          pending ? 'Working' : result === null ? null : result.ok ? result.message : result.error
        }
        extra={
          <Button
            type="submit"
            name="intent"
            value="preview"
            variant="outline"
            disabled={pending || !hydrated}
          >
            Preview
          </Button>
        }
      />
      {preview === null ? null : <WorkflowPreview preview={preview} lifecycle={lifecycle} />}
    </form>
  )
}
