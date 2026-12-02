import { describe, expect, it } from 'vitest'
import { packById } from '@/features/packs/registry'
import type { LocalOptionValue } from '@/features/packs/schema'
import { XX_CITATION } from '@/test/packs/xx/citation'
import { XX_CODE_OPTION, XX_LOCAL_OPTIONS, XX_PERMITS_OPTION } from '@/test/packs/xx/localOptions'
import { localOptionIssues } from './checks'
import type { LocalOptionsBody } from './schema'

function body(
  values: Record<string, LocalOptionValue>,
  facts: Record<string, number | null> = {},
): LocalOptionsBody {
  return { key: 'default', values, facts }
}

function meBody(code: string | null, residents: number): LocalOptionsBody {
  return body({ building_permits: true, building_code_choice: code }, { residents })
}

describe('local option issues', () => {
  it('rejects a choice the pack does not offer', () => {
    expect(localOptionIssues(body({ 'xx.code': 'other' }), XX_LOCAL_OPTIONS)).toEqual([
      { path: 'values.xx.code', message: 'not a choice this state allows' },
    ])
  })

  it('ignores options and facts the pack does not declare, and rejects a value of the wrong kind', () => {
    expect(
      localOptionIssues(
        body({ gone: true, 'xx.permits_issued': 'yes' }, { gone: 1 }),
        XX_LOCAL_OPTIONS,
      ),
    ).toEqual([{ path: 'values.xx.permits_issued', message: 'choose on or off' }])
    expect(localOptionIssues(body({ 'xx.code': true }), XX_LOCAL_OPTIONS)).toEqual([
      { path: 'values.xx.code', message: 'not a choice this state allows' },
    ])
  })

  it('rejects none where the option has no none label', () => {
    const strict = {
      ...XX_LOCAL_OPTIONS,
      options: [XX_PERMITS_OPTION, { ...XX_CODE_OPTION, none: null }],
    }
    expect(localOptionIssues(body({ 'xx.code': null }), strict)).toEqual([
      { path: 'values.xx.code', message: 'choose one of the choices' },
    ])
  })

  it('requires the mandated code above the threshold', () => {
    expect(
      localOptionIssues(
        body({ 'xx.code': 'xx.code.a' }, { 'xx.households': 4001 }),
        XX_LOCAL_OPTIONS,
      ),
    ).toEqual([
      {
        path: 'values.xx.code',
        message: 'towns over 4000 households must enforce Vellmora Code B',
      },
    ])
  })

  it('allows no code at or below the threshold and the mandated code above it', () => {
    expect(
      localOptionIssues(body({ 'xx.code': null }, { 'xx.households': 4000 }), XX_LOCAL_OPTIONS),
    ).toEqual([])
    expect(
      localOptionIssues(
        body({ 'xx.code': 'xx.code.b' }, { 'xx.households': 9000 }),
        XX_LOCAL_OPTIONS,
      ),
    ).toEqual([])
  })

  it('gives Maine its MUBEC refusal word for word', () => {
    const me = packById('me').manifest.localOptions
    const refusal = [
      {
        path: 'values.building_code_choice',
        message: 'towns over 4000 residents must enforce Maine Uniform Building and Energy Code',
      },
    ]
    expect(localOptionIssues(meBody('me.code.mubc', 4001), me)).toEqual(refusal)
    expect(localOptionIssues(meBody(null, 4001), me)).toEqual(refusal)
    expect(localOptionIssues(meBody('me.code.mubec', 4001), me)).toEqual([])
    expect(localOptionIssues(meBody('me.code.mubc', 4000), me)).toEqual([])
    expect(localOptionIssues(meBody(null, 4000), me)).toEqual([])
  })

  it('asks for the parent option before a child option is turned on', () => {
    const decl = XX_CITATION.manifest.localOptions
    const issue = {
      path: 'values.xx.code_board_zoning',
      message: 'turn on "The town has a code board" first',
    }
    expect(
      localOptionIssues(body({ 'xx.code_board': false, 'xx.code_board_zoning': true }), decl),
    ).toContainEqual(issue)
    expect(
      localOptionIssues(body({ 'xx.code_board': true, 'xx.code_board_zoning': true }), decl),
    ).not.toContainEqual(issue)
    expect(
      localOptionIssues(body({ 'xx.code_board': false, 'xx.code_board_zoning': false }), decl),
    ).not.toContainEqual(issue)
  })
})
