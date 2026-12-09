import { describe, expect, it } from 'vitest'
import { PackManifestSchema } from '@/features/packs/schema'
import { loadPartIssues } from '@/features/packs/schema/packPartIssues'
import { XX_APPEAL_CASES } from '@/test/packs/xx/appealLifecycles'
import { XX_OVERDUE_ROUTE } from '@/test/packs/xx/overdueRoute'

describe.each([
  ['appeal case', XX_APPEAL_CASES],
  ['overdue route', XX_OVERDUE_ROUTE],
])('the xx %s pack', (_name, pack) => {
  it('parses as a pack manifest', () => {
    const parsed = PackManifestSchema.safeParse(pack.manifest)
    expect(parsed.success ? [] : parsed.error.issues.map((i) => i.message)).toEqual([])
  })

  it('declares routes the load checks accept', () =>
    expect(loadPartIssues(PackManifestSchema.parse(pack.manifest), pack)).toEqual([]))
})
