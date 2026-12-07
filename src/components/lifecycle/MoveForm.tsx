'use client'

import { useState } from 'react'
import { ActionForm } from '@/components/ActionForm'
import { FormRenderer, type FormValue } from '@/components/forms/FormRenderer'
import type { ConfirmStep } from '@/components/useConfirmStep'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { PanelMove } from '@/features/lifecycle/panel/panelMoves'
import type { ActionResult } from '@/server/actionRunner'
import { DeciderSelect } from './DeciderSelect'
import { initialMoveValues, moveDateLimits, moveFormBody } from './moveFormData'

type Send = (formData: FormData) => Promise<ActionResult>

export function MoveForm({
  applicationId,
  owner,
  rowVersion,
  move,
  action,
  submitLabel = `Record: ${move.label}`,
  variant = 'outline',
  confirm,
}: {
  applicationId: string
  owner?: CaseRef
  rowVersion: number
  move: PanelMove
  action: Send
  submitLabel?: string
  variant?: 'default' | 'outline' | 'destructive'
  confirm?: ConfirmStep
}) {
  const [values, setValues] = useState<Record<string, FormValue>>(() => initialMoveValues(move))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const send: Send = async (formData) => {
    const reply = await action(formData)
    setErrors(reply.ok ? {} : (reply.fieldErrors ?? {}))
    return reply
  }
  return (
    <ActionForm
      action={send}
      submitLabel={submitLabel}
      variant={variant}
      className="max-w-xl"
      {...(confirm === undefined ? {} : { confirm })}
    >
      {owner === undefined || owner.kind === 'application' ? (
        <input type="hidden" name="applicationId" value={applicationId} />
      ) : (
        <>
          <input type="hidden" name="caseKind" value={owner.kind} />
          <input type="hidden" name="caseId" value={owner.id} />
        </>
      )}
      <input type="hidden" name="expectedRowVersion" value={rowVersion} />
      <input type="hidden" name="transitionKey" value={move.transitionKey} />
      <input type="hidden" name="values" value={JSON.stringify(values)} />
      <DeciderSelect deciders={move.deciders} />
      <FormRenderer
        includeStaffOnly
        form={moveFormBody(move)}
        values={values}
        errors={errors}
        dateLimits={moveDateLimits(move)}
        onChange={(key, value) => {
          setValues((prev) => ({ ...prev, [key]: value }))
          setErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => k !== key)))
        }}
      />
    </ActionForm>
  )
}
