'use client'

import { useState } from 'react'
import { ActionForm } from '@/components/ActionForm'
import { CivilOffenseLabel } from '@/components/citations/CivilOffenseLabel'
import { CheckField, SelectField, TextField } from '@/components/staff/fields'
import type { CitationRule } from '@/features/packs/schema'
import { addFineEntryAction, endFineEntryAction } from './actions'

export function AddFineEntryForm({
  offers,
  confirmation,
}: {
  offers: readonly (readonly [string, string])[]
  confirmation: CitationRule['civilOffenseCitation']
}) {
  const [model, setModel] = useState<'single' | 'two_fines'>('two_fines')
  return (
    <ActionForm action={addFineEntryAction} submitLabel="Add fine">
      <SelectField label="Group of violations" name="offerKey" options={offers} required />
      <TextField label="Ordinance section" name="ordinanceSection" required />
      <TextField
        label="Short description"
        name="label"
        required
        hint="For example, parking in a front yard."
      />
      <fieldset className="grid gap-2">
        <legend className="text-sm font-medium">How the fine is set</legend>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="radio"
            name="model"
            value="two_fines"
            checked={model === 'two_fines'}
            onChange={() => setModel('two_fines')}
            className="mt-1 size-4 shrink-0 accent-action"
          />
          <span>A fine if not contested, and the most the board may impose if contested</span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="radio"
            name="model"
            value="single"
            checked={model === 'single'}
            onChange={() => setModel('single')}
            className="mt-1 size-4 shrink-0 accent-action"
          />
          <span>One fine</span>
        </label>
      </fieldset>
      {model === 'single' ? (
        <TextField label="Fine" name="fine" inputMode="decimal" required hint="In dollars." />
      ) : (
        <>
          <TextField
            label="Fine if not contested"
            name="uncontestedFine"
            inputMode="decimal"
            required
            hint="In dollars."
          />
          <TextField
            label="Most the board may impose if contested"
            name="contestedMax"
            inputMode="decimal"
            required
            hint="In dollars."
          />
        </>
      )}
      <TextField label="Takes effect" name="effectiveFrom" type="date" required />
      <CheckField
        name="civilOffenseConfirmed"
        label={<CivilOffenseLabel citation={confirmation} />}
        required
      />
    </ActionForm>
  )
}

export function EndFineEntryForm({ entryId, label }: { entryId: string; label: string }) {
  return (
    <ActionForm
      action={endFineEntryAction}
      submitLabel="Set end date"
      submitAccessibleLabel={`Set the end date for ${label}`}
      confirm={{
        title: `End ${label}?`,
        body: 'Citations issued before that day keep this fine. From that day it is no longer offered, and the date cannot be changed.',
        confirmLabel: 'Set end date',
      }}
      compact
    >
      <input type="hidden" name="entryId" value={entryId} />
      <TextField label="No longer applies from" name="effectiveTo" type="date" required />
    </ActionForm>
  )
}
