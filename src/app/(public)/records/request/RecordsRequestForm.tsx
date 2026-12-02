'use client'

import { ActionForm } from '@/components/ActionForm'
import { AreaField, SelectField, TextField } from '@/components/staff/fields'
import type { ResidencyQuestion } from '@/features/rtk/residency'
import { submitRecordsRequestAction } from './actions'

const CHOOSE_ONE = ['', 'Choose one'] as const

export function RecordsRequestForm({
  email,
  residency = null,
}: {
  email: string | null
  residency?: { question: ResidencyQuestion; required: boolean } | null
}) {
  return (
    <ActionForm
      action={submitRecordsRequestAction}
      submitLabel="Send request"
      variant="default"
      className="flex max-w-xl flex-col gap-5"
    >
      <AreaField
        label="What records are you asking for?"
        name="description"
        hint="Name the property, the dates, and the kind of record if you know them."
        required
        maxLength={5000}
        rows={6}
      />
      <p className="m-0 text-base">Your name and contact details are seen only by town staff.</p>
      <TextField
        label="Your name (optional)"
        name="requesterName"
        maxLength={200}
        autoComplete="name"
      />
      <TextField
        label="Your email"
        name="email"
        type="email"
        hint="The town sends your receipt and its answer here."
        required
        maxLength={320}
        autoComplete="email"
        defaultValue={email ?? ''}
      />
      {residency === null ? null : (
        <SelectField
          label={residency.question.prompt}
          name="residencyCategory"
          required={residency.required}
          options={[CHOOSE_ONE, ...residency.question.options]}
        />
      )}
      <TextField
        label="Your phone (optional)"
        name="phone"
        type="tel"
        maxLength={40}
        autoComplete="tel"
      />
    </ActionForm>
  )
}
