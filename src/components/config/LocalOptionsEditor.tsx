'use client'

import { useEditorContext } from '@/components/config/EditorContextProvider'
import { Check, FieldError, type FieldErrors, Input, Pick } from '@/components/config/primitives'
import type { LocalOptionField } from '@/features/localOptions/editorModel'
import type { LocalOptionsBody } from '@/features/localOptions/schema'
import type { LocalOptionValue } from '@/features/packs/schema'

interface Props {
  body: LocalOptionsBody
  onChange: (next: LocalOptionsBody) => void
  errors: FieldErrors
}

const NONE = ''

function toCount(raw: string): number | null {
  const parsed = Number.parseInt(raw, 10)
  return Number.isNaN(parsed) ? null : parsed
}

function keyOf(field: LocalOptionField): string {
  return field.name.slice(field.name.indexOf('.') + 1)
}

function Citation({ citation }: { citation: { label: string; url: string | null } }) {
  return (
    <p className="text-sm text-muted-foreground">
      {citation.url === null ? (
        citation.label
      ) : (
        <a href={citation.url} className="underline">
          {citation.label}
        </a>
      )}
    </p>
  )
}

function Guidance({ field }: { field: LocalOptionField }) {
  if (field.kind === 'fact') return null
  return (
    <>
      {field.help !== null && <p className="text-sm text-muted-foreground">{field.help}</p>}
      {field.requires !== null && (
        <p className="text-sm text-muted-foreground">Needs: {field.requires.label}</p>
      )}
    </>
  )
}

export function LocalOptionsEditor({ body, onChange, errors }: Props) {
  const model = useEditorContext().localOptions ?? []
  const setValue = (key: string, value: LocalOptionValue) =>
    onChange({ ...body, values: { ...body.values, [key]: value } })
  const setFact = (key: string, value: number | string | null) =>
    onChange({ ...body, facts: { ...body.facts, [key]: value } })
  return (
    <div className="space-y-3">
      {model.map((field) => {
        const key = keyOf(field)
        return (
          <div key={field.name}>
            {field.kind === 'on_off' && (
              <>
                <Check
                  label={field.label}
                  checked={body.values[key] === true}
                  onChange={(checked) => setValue(key, checked)}
                />
                <Guidance field={field} />
                <Citation citation={field.citation} />
              </>
            )}
            {field.kind === 'choice' && (
              <>
                {field.fixed ? (
                  <p>
                    <span className="font-medium">{field.label}: </span>
                    {chosenLabel(field, body.values[key] ?? null)}
                  </p>
                ) : (
                  <Pick
                    label={field.label}
                    value={asKey(body.values[key])}
                    options={[
                      ...(field.noneLabel === null ? [] : [[NONE, field.noneLabel] as const]),
                      ...field.choices.map((c) => [c.key, c.label] as const),
                    ]}
                    onChange={(e) => setValue(key, e.target.value === NONE ? null : e.target.value)}
                  />
                )}
                <Guidance field={field} />
                <Citation citation={field.citation} />
              </>
            )}
            {field.kind === 'fact' && field.choices !== undefined && (
              <Pick
                label={field.label}
                value={typeof body.facts[key] === 'string' ? String(body.facts[key]) : NONE}
                options={[
                  [NONE, 'Not set'] as const,
                  ...field.choices.map((c) => [c.key, c.label] as const),
                ]}
                onChange={(e) => setFact(key, e.target.value === NONE ? null : e.target.value)}
              />
            )}
            {field.kind === 'fact' && field.choices === undefined && (
              <Input
                label={field.label}
                type="number"
                min={0}
                value={typeof body.facts[key] === 'number' ? String(body.facts[key]) : ''}
                onChange={(e) => setFact(key, toCount(e.target.value))}
              />
            )}
            <FieldError errors={errors} name={field.name} />
          </div>
        )
      })}
    </div>
  )
}

function asKey(value: LocalOptionValue | undefined): string {
  return typeof value === 'string' ? value : NONE
}

function chosenLabel(
  field: Extract<LocalOptionField, { kind: 'choice' }>,
  value: LocalOptionValue,
): string {
  if (value === null) return field.noneLabel ?? ''
  return field.choices.find((c) => c.key === value)?.label ?? field.choices[0]?.label ?? ''
}
