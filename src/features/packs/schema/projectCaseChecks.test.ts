import { describe, expect, it } from 'vitest'
import { XX_SEQRA, XX_SEQRA_PACK } from '@/test/packs/xx/projectCase'
import { XX_PROJECT_FINALITY, XX_PROJECT_LIFECYCLE } from '@/test/packs/xx/projectFinality'
import type { Lifecycle } from './lifecycle'
import { type PackManifest, PackManifestSchema } from './manifest'

function issuesOf(manifest: PackManifest): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

const base = XX_PROJECT_FINALITY.manifest

function withProjectLifecycles(...lifecycles: Lifecycle[]): PackManifest {
  const others = (base.lifecycles ?? []).filter((l) => l.caseKind !== 'project_case')
  return { ...base, lifecycles: [...others, ...lifecycles] }
}

const SILENT: Lifecycle = {
  ...XX_PROJECT_LIFECYCLE,
  transitions: XX_PROJECT_LIFECYCLE.transitions.map(({ emits: _emits, ...t }) => t),
}

describe('project case lifecycles in a manifest', () => {
  it('accepts one project lifecycle whose move emits the final approval', () => {
    expect(issuesOf(base)).toEqual([])
    expect(issuesOf(XX_SEQRA_PACK.manifest)).toEqual([])
  })

  it('refuses a second project lifecycle', () =>
    expect(issuesOf(withProjectLifecycles(XX_PROJECT_LIFECYCLE, XX_SEQRA))).toContain(
      'lifecycles xx.project, xx.seqra are project_case lifecycles; a pack declares at most one',
    ))

  it('refuses a project lifecycle with no move emitting the final approval a rule waits on', () =>
    expect(issuesOf(withProjectLifecycles(SILENT))).toContain(
      'lifecycle xx.project@1: project_final_approval is awaited, so a move of the project lifecycle must emit it',
    ))
})
