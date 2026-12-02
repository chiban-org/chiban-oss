import { NH_STARTERS } from '@packs/nh/starters'
import { describe, expect, it } from 'vitest'
import { fieldErrorsFor } from '@/features/config/publishErrors'
import { validateBody } from '@/features/config/store'

describe('fieldErrorsFor', () => {
  it('keys a local options issue by its full path', () => {
    const refusal = 'towns over 4000 residents must enforce Maine Uniform Building and Energy Code'
    expect(
      fieldErrorsFor({ invalid: [{ path: 'values.building_code_choice', message: refusal }] }),
    ).toEqual({ 'values.building_code_choice': refusal })
    expect(
      fieldErrorsFor({ invalid: [{ path: 'facts.residents', message: 'Too high.' }] }),
    ).toEqual({ 'facts.residents': 'Too high.' })
  })

  it('a workflow step with no name asks to name every step, once', () => {
    const type = NH_STARTERS.find((s) => s.applicationType.workflow.substeps.length > 0)
    if (type === undefined) throw new Error('no starter with steps')
    const body = {
      ...type.applicationType,
      workflow: {
        ...type.applicationType.workflow,
        substeps: [
          ...type.applicationType.workflow.substeps,
          { state: 'under_review', key: '', label: '' },
        ],
      },
    }
    const checked = validateBody('application_type', body)
    const issues = checked.ok ? [] : checked.issues
    expect(fieldErrorsFor({ invalid: issues }).workflow).toBe('Name every step.')
  })

  it('puts missing bindings next to the bindings field and names them in words', () => {
    const e = fieldErrorsFor({ missingBindings: ['nh.bp.decision'] })
    expect(e.bindings).toContain('Building permit decision deadline')
    expect(e.bindings).not.toContain('nh.bp.decision')
  })

  it('maps each publish error to the field that caused it', () => {
    expect(fieldErrorsFor({ missingClassification: true }).classification).toBeDefined()
    expect(fieldErrorsFor({ unknownBindings: ['x'] }).bindings).toContain('x')
    expect(fieldErrorsFor({ missingReferences: ['form:bp-form'] }).references).toContain(
      'the form bp-form',
    )
    expect(fieldErrorsFor({ finalChecklistCount: 2 }).checklists).toContain('2 are ticked')
    expect(fieldErrorsFor({ unknownMergeFields: ['nope'] }).body).toContain('nope')
    expect(fieldErrorsFor({ unknownFieldRefs: ['ghost_area'] }).lines).toContain('Ghost area')
  })

  it('maps policy violations to the value or adoption record', () => {
    expect(
      fieldErrorsFor({
        policyViolations: [{ ruleKey: 'town.bp.validity', error: 'adoption_record_missing' }],
      }).adoption,
    ).toBeDefined()
    expect(
      fieldErrorsFor({
        policyViolations: [
          { ruleKey: 'nh.code.technical_requirements', error: 'locally_prohibited' },
        ],
      }).value,
    ).toContain('cannot')
  })

  it('maps schema issues to the first segment of their path, and permission errors to the form', () => {
    const e = fieldErrorsFor({
      invalid: [{ path: 'fields.1.options', message: 'options required' }],
    })
    expect(e.fields).toContain('options required')
    expect(fieldErrorsFor('forbidden')._form).toBeDefined()
    expect(fieldErrorsFor('not_draft')._form).toBeDefined()
  })

  it('names template refusals in plain words', () => {
    expect(fieldErrorsFor({ disallowedMergeFields: ['party.applicant.name'] }).body).toContain(
      'Applicant name',
    )
    expect(fieldErrorsFor({ missingLockedBlocks: ['decision.appealRights'] }).body).toContain(
      'Appeal rights',
    )
    expect(fieldErrorsFor({ unknownBlocks: ['order.lienWarning'] }).body).toContain('Lien warning')
    expect(
      fieldErrorsFor({ missingRequired: ['citation.ordinanceSection', 'citation.facts'] }).body,
    ).toBe(
      'Put back what state law requires on this document: Ordinance section violated, Facts of the offense.',
    )
  })
})
