import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ApplicationTypeBodySchema } from '@/features/applications/applicationTypeSchema'
import { ConditionLibraryBodySchema } from '@/features/conditions/conditionSchema'
import { FeeScheduleBodySchema } from '@/features/fees/feeSchema'
import { conditionFields } from '@/features/forms/condition'
import { FormBodySchema } from '@/features/forms/formSchema'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StarterBundle } from '@/features/packs/schema'
import { KY_PACK } from '../index'
import { KY_DIRECT_ISSUE_SWITCH } from '../switches'
import { KY_STARTERS } from './index'

const PREFIXES = ['MA', 'BP', 'SF', 'EL', 'VAR', 'CU', 'AA', 'PP', 'FP']

const EXPECTED_BINDINGS: Record<string, string[]> = {
  BP: [],
  SF: [],
  EL: [],
  MA: [
    'ky.appeal.court',
    'ky.lurc.certificate',
    'ky.lurc.map_update',
    'ky.ma.commission',
    'ky.ma.legislative',
    'ky.ma.mail_lead',
    'ky.ma.post_request_deadline',
    'ky.ma.publication_lead',
    'ky.ma.review_window',
    'ky.ma.sign_lead',
    'ky.ma.tie',
  ],
  VAR: ['ky.appeal.boa_court', 'ky.boa.appeal_publication_lead', 'ky.lurc.certificate'],
  CU: [
    'ky.appeal.boa_court',
    'ky.boa.appeal_publication_lead',
    'ky.cu.mail_lead',
    'ky.cup.annual_review',
    'ky.cup.review_hearing_notice',
    'ky.lurc.certificate',
  ],
  AA: [
    'ky.aa.decision',
    'ky.aa.letter_lead',
    'ky.appeal.admin_to_boa',
    'ky.appeal.boa_court',
    'ky.boa.appeal_publication_lead',
  ],
  PP: ['ky.appeal.court', 'ky.lurc.certificate', 'ky.plat.preliminary_decision'],
  FP: ['ky.appeal.court', 'ky.plat.final_decision'],
}

function starter(prefix: string): StarterBundle {
  const found = KY_STARTERS.find((s) => s.applicationType.prefix === prefix)
  if (found === undefined) throw new Error(`no ${prefix} starter`)
  return found
}

beforeAll(() => setActivePackForTest(KY_PACK))
afterAll(() => setActivePackForTest(null))

describe('Kentucky starters', () => {
  it('ships one starter per application classification, with unique ids and prefixes', () => {
    expect(KY_STARTERS.map((s) => s.applicationType.prefix).sort()).toEqual([...PREFIXES].sort())
    const enforcement = new Set(KY_PACK.manifest.roles.classifications.enforcement)
    const wanted = KY_PACK.manifest.classifications
      .map((c) => c.key)
      .filter((k) => !enforcement.has(k) && k !== 'ky.enforcement_zoning')
    expect(KY_STARTERS.map((s) => s.applicationType.classification).sort()).toEqual(
      [...wanted].sort(),
    )
    expect(new Set(KY_STARTERS.map((s) => s.id)).size).toBe(KY_STARTERS.length)
    expect(KY_STARTERS.every((s) => s.id.startsWith('ky.starter.'))).toBe(true)
  })

  it('every binding is a pack rule and each starter binds exactly its expected rules', () => {
    const known = new Set(KY_PACK.manifest.rules.map((r) => r.key))
    for (const s of KY_STARTERS) {
      const prefix = s.applicationType.prefix
      expect([...s.applicationType.bindings].sort(), s.id).toEqual(EXPECTED_BINDINGS[prefix])
      for (const b of s.applicationType.bindings) expect(known.has(b), `${s.id} ${b}`).toBe(true)
    }
  })

  it('every starter body passes its schema and resolves its own references', () => {
    for (const s of KY_STARTERS) {
      expect(FormBodySchema.safeParse(s.form).success, s.id).toBe(true)
      expect(FeeScheduleBodySchema.safeParse(s.feeSchedule).success, s.id).toBe(true)
      expect(ConditionLibraryBodySchema.safeParse(s.conditionLibrary).success, s.id).toBe(true)
      expect(ApplicationTypeBodySchema.safeParse(s.applicationType).success, s.id).toBe(true)
      const t = s.applicationType
      expect(t.formKey).toBe(s.form.key)
      expect(t.feeScheduleKey).toBe(s.feeSchedule.key)
      expect(t.conditionLibraryKey).toBe(s.conditionLibrary.key)
      expect(t.checklistKeys).toEqual(s.checklists.map((c) => c.key))
      expect(t.templateKeys).toEqual(s.templates.map((x) => x.key))
    }
  })

  it('every document condition reads a question its own form asks', () => {
    for (const s of KY_STARTERS) {
      const keys = new Set(s.form.fields.map((f) => f.key))
      for (const item of s.applicationType.documents ?? []) {
        for (const field of item.requiredIf === undefined ? [] : conditionFields(item.requiredIf)) {
          expect(keys.has(field), `${s.id} ${item.key} ${field}`).toBe(true)
        }
      }
    }
  })

  it.each([
    'BP',
    'SF',
  ])('the %s building starter requires the workers compensation affidavit to file', (prefix) => {
    const affidavit = starter(prefix).applicationType.documents?.find(
      (d) => d.key === 'workers_comp_affidavit',
    )
    expect(affidavit).toMatchObject({
      label: "Workers' compensation and unemployment insurance affidavit",
      stage: 'to_file',
      waivable: false,
    })
    expect(affidavit?.requiredIf).toBeUndefined()
    expect(affidavit?.optional).toBeUndefined()
  })

  it('the commercial permit asks the building facts, church and locker plant', () => {
    const fields = starter('BP').form.fields.map((f) => f.key)
    expect(fields).toEqual(
      expect.arrayContaining([
        'stories',
        'floor_area_sq_ft',
        'occupancy_group',
        'occupant_load',
        'church',
        'frozen_food_locker_plant',
      ]),
    )
  })

  it('the electrical permit carries the exception fields and statement', () => {
    const s = starter('EL')
    expect(s.form.fields.map((f) => f.key)).toEqual(
      expect.arrayContaining(['work_by', 'license_exception']),
    )
    expect(s.applicationType.documents?.map((d) => d.key)).toContain('license_exception_statement')
  })

  it('the administrative appeal form asks for the date the appellant got notice', () => {
    const fields = starter('AA').form.fields
    const notice = fields.find((f) => f.fact === 'appealedDecisionDate')
    expect(notice?.label).toBe("Date you received notice of the official's action")
    expect(fields.find((f) => f.label === 'Date of the decision')).toBeDefined()
    expect(fields.map((f) => f.key)).toEqual(
      expect.arrayContaining(['decision_appealed', 'grounds']),
    )
  })

  it('the conditional use form names the use and the zoning section that lists it', () => {
    const labels = starter('CU').form.fields.map((f) => f.label)
    expect(labels).toContain('Conditional use applied for')
    expect(labels).toContain('Zoning section that lists this conditional use (KRS 100.237(1))')
  })

  it('the plat forms ask for lots, and the final plat for the preliminary plat number', () => {
    expect(starter('PP').form.fields.map((f) => f.key)).toContain('lots_proposed')
    expect(starter('FP').form.fields.map((f) => f.key)).toEqual(
      expect.arrayContaining(['lots_proposed', 'preliminary_plat_number']),
    )
  })

  it('conditional use closes only when staff close it, so the annual review clock keeps running', () => {
    expect(starter('CU').applicationType.workflow.closesOn).toBe('staff_closes')
  })

  it('every starter with a restriction pays at intake and carries both clerk lines', () => {
    for (const prefix of ['VAR', 'CU', 'PP']) {
      const s = starter(prefix)
      expect(s.applicationType.payTiming, prefix).toBe('at_intake')
      expect(s.feeSchedule.lines.map((l) => l.code)).toEqual(
        expect.arrayContaining(['clerk_restriction_filing', 'clerk_restriction_completion']),
      )
    }
  })

  it('every starter classification declares appeal rights, and the board ones name the Circuit Court', () => {
    for (const s of KY_STARTERS) {
      const classification = KY_PACK.manifest.classifications.find(
        (c) => c.key === s.applicationType.classification,
      )
      expect(classification?.appealRights.length, s.id).toBeGreaterThan(0)
    }
    const text = (prefix: string) =>
      KY_PACK.manifest.classifications.find(
        (c) => c.key === starter(prefix).applicationType.classification,
      )?.appealRights
    for (const prefix of ['VAR', 'CU', 'AA']) expect(text(prefix)).toContain('Circuit Court')
    expect(text('BP')).toContain('KRS 198B.070')
  })

  it('only the commercial building permit refuses direct issue, because it needs plan review', () => {
    const direct = (prefix: string) =>
      starter(prefix).applicationType.workflow.switches?.[KY_DIRECT_ISSUE_SWITCH]
    expect(direct('BP')).toBe(false)
    expect(direct('SF')).toBe(true)
    expect(direct('EL')).toBe(true)
  })

  it('the commercial and single-family permits share their conditions, documents, substeps and fee line', () => {
    const bp = starter('BP')
    const sf = starter('SF')
    expect(sf.conditionLibrary.conditions).toEqual(bp.conditionLibrary.conditions)
    expect(sf.applicationType.documents).toEqual(bp.applicationType.documents)
    expect(sf.applicationType.workflow.substeps).toEqual(bp.applicationType.workflow.substeps)
    expect(sf.feeSchedule.lines).toEqual(bp.feeSchedule.lines)
  })

  it('every fee line is for the town to set and priced at zero', () => {
    for (const s of KY_STARTERS) {
      for (const line of s.feeSchedule.lines) {
        expect(line.townSets, `${s.id} ${line.code}`).toBe(true)
        expect(JSON.stringify(line.expr)).not.toMatch(/"(cents|centsPerUnit)":[1-9]/)
      }
    }
  })

  it('no starter text names a Maine or New Hampshire statute or board', () => {
    expect(JSON.stringify(KY_STARTERS)).not.toMatch(
      /\bRSA\b|MRSA|\bZBA\b|[Ss]electmen|Right-to-Know|New Hampshire|Maine/,
    )
  })

  it('keys the map amendment substeps to the lifecycle states, each set on entry', () => {
    expect(
      starter('MA').applicationType.workflow.substeps.map((s) => [s.state, s.key, s.onEntry]),
    ).toEqual([
      ['commission_review', 'hearing', true],
      ['tied', 'tie', true],
      ['awaiting_legislative_body', 'recommended', true],
      ['with_legislative_body', 'with_legislative_body', true],
      ['adopted', 'adopted', true],
    ])
  })
})
