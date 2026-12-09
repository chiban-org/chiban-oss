import { describe, expect, it } from 'vitest'
import { loadPack } from '@/features/packs/loadPack'
import { packById, withPackForTest } from '@/features/packs/registry'
import { XX_PACK } from '@/test/packs/xx'
import { XX_APPEAL_CASES } from '@/test/packs/xx/appealLifecycles'
import { XX_APPEAL_MANIFEST, XX_ROUTE } from '@/test/packs/xx/phaseFourFields'
import { AppealRouteWhenSchema } from './appealRoutes'
import { PackManifestSchema } from './manifest'
import { loadPartIssues, packPartIssues } from './packPartIssues'
import type { StatePack } from './statePack'

const PACKS: [string, StatePack][] = [
  ['nh', packById('nh')],
  ['me', packById('me')],
  ['ky', packById('ky')],
  ['xx', XX_PACK],
]
const EXCLUDING_ROUTE = 0
const EXCLUDED_MESSAGE =
  'appealRoute xx.admin_to_board: excludedClassifications names xx.excluded, which the pack does not declare'

describe('pack part cross-checks', () => {
  it.each(PACKS)('%s parts cross-check cleanly', (_id, pack) =>
    expect(packPartIssues(PackManifestSchema.parse(pack.manifest), pack)).toEqual([]))

  it('reports an undeclared excluded classification to the generator only', () => {
    const m = PackManifestSchema.parse(XX_APPEAL_CASES.manifest)
    expect(loadPartIssues(m, XX_APPEAL_CASES)).toEqual([])
    expect(packPartIssues(m, XX_APPEAL_CASES)).toEqual([
      { path: ['appealRoutes', EXCLUDING_ROUTE], message: EXCLUDED_MESSAGE },
    ])
  })

  it('loads an xx pack whose route excludes an undeclared classification', () =>
    expect(withPackForTest(XX_APPEAL_CASES, () => loadPack().id)).toBe('xx'))

  it('names a route whose lifecycle is not an appeal lifecycle, at the route', () => {
    const route = { ...XX_ROUTE, lifecycle: 'xx.permit' }
    const pack: StatePack = { ...XX_PACK, manifest: XX_APPEAL_MANIFEST, appealRoutes: [route] }
    expect(packPartIssues(PackManifestSchema.parse(XX_APPEAL_MANIFEST), pack)).toEqual([
      {
        path: ['appealRoutes', 0],
        message: 'appealRoute xx.admin_to_board: lifecycle xx.permit is not an appeal lifecycle',
      },
    ])
  })

  it('refuses a malformed route condition', () =>
    expect(AppealRouteWhenSchema.safeParse({ classification: 7 }).success).toBe(false))
})
