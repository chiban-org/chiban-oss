import { z } from 'zod'
import type { FormField } from '@/features/forms/formSchema'
import { civilDateSchema } from '@/features/packs/schema/rules'
import type { StepRefs } from './types'

export const uuidSchema = z.uuid()
export const civilDateField = civilDateSchema
export const countSchema = z.number().int().min(0)
export const noteSchema = z.string().trim().min(1)

export const NO_REFS: StepRefs = {
  documentIds: [],
  hearingIds: [],
  noticeSetIds: [],
  legislativeHearingIds: [],
}

export function outcomeLabel(key: string): string {
  const spaced = key.replaceAll('_', ' ')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

export function dateField(key: string, label: string): FormField {
  return { key, label, type: 'date', required: true }
}

export function textField(key: string, label: string, required: boolean): FormField {
  return { key, label, type: 'text', required }
}

export function countField(key: string, label: string): FormField {
  return { key, label, type: 'integer', required: true, validation: { min: 0 } }
}

export function noteField(): FormField {
  return { key: 'note', label: 'Note', type: 'textarea', required: false }
}

export function choiceField(key: string, label: string, values: readonly string[]): FormField {
  return {
    key,
    label,
    type: 'select',
    required: true,
    options: values.map((value) => ({ value, label: outcomeLabel(value) })),
  }
}

export function outcomeField(outcomes: readonly string[]): FormField {
  return choiceField('outcome', 'Outcome', outcomes)
}

export function refsOf(
  payload: Record<string, unknown>,
  key: keyof StepRefs,
  field: string,
): StepRefs {
  const id = payload[field]
  return { ...NO_REFS, [key]: typeof id === 'string' ? [id] : [] }
}
