'use client'

import { Pick } from '@/components/config/primitives'
import { usePackText } from '@/components/PackTextProvider'
import type { Vocabulary } from '@/features/packs/vocabulary'
import { kindLabel } from '@/features/templates/kinds/kindWords'
import type { TemplateKind } from '@/features/templates/templateSchema'

function kindOptions(kinds: readonly TemplateKind[], words: Vocabulary): [TemplateKind, string][] {
  return kinds.map((kind) => [kind, kindLabel(kind, words)])
}

export function KindPicker({
  value,
  kinds,
  locked,
  onChange,
}: {
  value: TemplateKind
  kinds: readonly TemplateKind[]
  locked: boolean
  onChange: (kind: TemplateKind) => void
}) {
  const { vocabulary } = usePackText()
  return (
    <Pick
      label="Kind of document"
      value={value}
      options={kindOptions(kinds, vocabulary)}
      disabled={locked}
      hint={locked ? 'The kind cannot change once a version has been put into use.' : undefined}
      onChange={(e) => {
        const next = kinds.find((k) => k === e.target.value)
        if (next !== undefined) onChange(next)
      }}
    />
  )
}
