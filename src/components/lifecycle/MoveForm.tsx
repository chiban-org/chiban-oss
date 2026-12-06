'use client'

import { useState } from 'react'
import { ActionForm } from '@/components/ActionForm'
import { FormRenderer, type FormValue } from '@/components/forms/FormRenderer'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import type { PanelMove } from '@/features/lifecycle/panel/panelMoves'
import type { ActionResult } from '@/server/actionRunner'
import { initialMoveValues, moveDateLimits, moveFormBody } from './moveFormData'

type Send = (formData: FormData) => Promise<ActionResult>

export function MoveForm({
  applicationId,
  rowVersion,
  move,
  action,
}: {
  applicationId: string
  rowVersion: number
  move: PanelMove
  action: Send
}) {
  const [values, setValues] = useState<Record<string, FormValue>>(() => initialMoveValues(move))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const send: Send = async (formData) => {
    const reply = await action(formData)
    setErrors(reply.ok ? {} : (reply.fieldErrors ?? {}))
    return reply
  }
  return (
    <ActionForm action={send} submitLabel={`Record: ${move.label}`} className="max-w-xl">
      <input type="hidden" name="applicationId" value={applicationId} />
      <input type="hidden" name="expectedRowVersion" value={rowVersion} />
      <input type="hidden" name="transitionKey" value={move.transitionKey} />
      <input type="hidden" name="values" value={JSON.stringify(values)} />
      {move.deciders.length === 0 ? null : (
        <label className="mb-4 grid max-w-xl gap-1 text-sm">
          Decided by
          <NativeSelect name="decidedBy" defaultValue="">
            <NativeSelectOption value="">Me</NativeSelectOption>
            {move.deciders.map((d) => (
              <NativeSelectOption key={d.userId} value={d.userId}>
                {d.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
      )}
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
