import { describe, expect, it } from 'vitest'
import {
  ApplicationTypeBodyFields,
  ApplicationTypeBodySchema,
} from '@/features/applications/applicationTypeSchema'
import { packById, withPackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'
import { sourceOf } from './sourceOf'
import { CodeKeySchema, PackSourceSchema, RuleRefSchema } from './sourceSchema'

const PACKS: [string, StatePack][] = [
  ['nh', packById('nh')],
  ['me', packById('me')],
  ['ky', packById('ky')],
  ['xx', XX_PACK],
]

describe('the pack source schema', () => {
  it.each(PACKS)('%s source parses whichever pack is active', (_id, pack) => {
    const code = { holidays: { 'test.holidays': pack.holidays }, remediations: {} }
    for (const active of ['nh', 'me', 'ky'])
      withPackForTest(packById(active), () =>
        expect(PackSourceSchema.safeParse(sourceOf(pack, code, {})).error?.issues ?? []).toEqual(
          [],
        ),
      )
  })

  it('leaves the classification check to the pack-reading pass', () =>
    withPackForTest(packById('nh'), () => {
      const ky = packById('ky').starters[0]?.applicationType
      expect(ApplicationTypeBodyFields.safeParse(ky).success).toBe(true)
      expect(
        ApplicationTypeBodySchema.safeParse(ky).error?.issues.map((i) => i.path.join('.')),
      ).toEqual(['classification'])
    }))

  it('refuses a malformed code key', () =>
    expect(CodeKeySchema.safeParse('Holidays').success).toBe(false))

  it('refuses a rule reference with no version', () =>
    expect(RuleRefSchema.safeParse('xx.bp.decision').success).toBe(false))
})
