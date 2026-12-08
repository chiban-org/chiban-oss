import { z } from 'zod'
import type { Lifecycle } from '../lifecycle'
import { CitationSchema } from '../primitives'

export const CertificateKindSchema = z.strictObject({
  key: z.string().min(1),
  label: z.string().min(1),
  numberPrefix: z.string().regex(/^[A-Z][A-Z0-9]*$/),
  citation: CitationSchema,
})
export type CertificateKind = z.infer<typeof CertificateKindSchema>

function repeated(values: readonly string[]): string[] {
  return [...new Set(values.filter((v, i) => values.indexOf(v) !== i))]
}

export function certificateIssues(
  kinds: readonly CertificateKind[],
  lifecycles: readonly Lifecycle[],
): string[] {
  const keys = new Set(kinds.map((k) => k.key))
  const named = lifecycles.flatMap((l) =>
    l.transitions.flatMap((t) =>
      (t.effects ?? [])
        .filter((e) => e.type === 'issue_certificate' && !keys.has(e.certificate as string))
        .map(
          (e) =>
            `Lifecycle ${l.key}@${String(l.version)} move ${t.key} issues certificate ${String(e.certificate)}, which the pack does not declare.`,
        ),
    ),
  )
  return [
    ...repeated(kinds.map((k) => k.key)).map((k) => `Certificate kind ${k} is declared twice.`),
    ...repeated(kinds.map((k) => k.numberPrefix)).map(
      (p) => `Certificate number prefix ${p} is used by more than one certificate kind.`,
    ),
    ...named,
  ]
}
