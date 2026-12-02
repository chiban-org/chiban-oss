import { localOptionIssues } from '@/features/localOptions/checks'
import { localOptionEditorModel } from '@/features/localOptions/editorModel'
import {
  classificationOpen,
  defaultOptionValues,
  provisionKindOpen,
} from '@/features/localOptions/evaluate'
import { localOptionHistoryLabels } from '@/features/localOptions/historyLabels'
import type { LocalOptionsBody } from '@/features/localOptions/schema'
import type {
  ChoiceOption,
  LocalOption,
  LocalOptionCondition,
  LocalOptionConstraint,
  LocalOptionsDeclaration,
  LocalOptionValues,
  TownFact,
} from '@/features/packs/schema'
import { XX_LOCAL_OPTIONS } from '@/test/packs/xx/localOptions'
import { type FieldProbe, probe } from './probe'

const CODE_KEY = 'xx.code'
const PERMITS_KEY = 'xx.permits_issued'
const FACT_KEY = 'xx.households'

const VALUE_GRID: LocalOptionValues[] = [
  { [PERMITS_KEY]: true, [CODE_KEY]: 'xx.code.a' },
  { [PERMITS_KEY]: false, [CODE_KEY]: 'xx.code.a' },
  { [PERMITS_KEY]: true, [CODE_KEY]: null },
  { [PERMITS_KEY]: false, [CODE_KEY]: null },
]

const BODIES: LocalOptionsBody[] = [
  { key: 'default', values: { [CODE_KEY]: 'xx.code.a' }, facts: { [FACT_KEY]: 5000 } },
  {
    key: 'default',
    values: { [CODE_KEY]: 'xx.code.a', [PERMITS_KEY]: true },
    facts: { [FACT_KEY]: 5000 },
  },
  { key: 'default', values: { [CODE_KEY]: 'xx.code.b' }, facts: { [FACT_KEY]: 5000 } },
  { key: 'default', values: { [CODE_KEY]: 'xx.code.a' }, facts: { [FACT_KEY]: 4001 } },
]

const mapOption = (
  decl: LocalOptionsDeclaration,
  key: string,
  change: (option: LocalOption) => LocalOption,
): LocalOptionsDeclaration => ({
  ...decl,
  options: decl.options.map((option) => (option.key === key ? change(option) : option)),
})

const mapChoice = (
  decl: LocalOptionsDeclaration,
  change: (option: ChoiceOption) => ChoiceOption,
): LocalOptionsDeclaration =>
  mapOption(decl, CODE_KEY, (option) => (option.kind === 'choice' ? change(option) : option))

const mapFact = (
  decl: LocalOptionsDeclaration,
  change: (fact: TownFact) => TownFact,
): LocalOptionsDeclaration => ({ ...decl, townFacts: decl.townFacts.map(change) })

const mapConstraint = (
  decl: LocalOptionsDeclaration,
  change: (constraint: LocalOptionConstraint) => LocalOptionConstraint,
): LocalOptionsDeclaration => ({ ...decl, constraints: decl.constraints.map(change) })

const observeModel = (decl: LocalOptionsDeclaration): unknown => localOptionEditorModel(decl)

const observeHistoryLabels = (decl: LocalOptionsDeclaration): unknown =>
  localOptionHistoryLabels(decl)

const observeDefaults = (decl: LocalOptionsDeclaration): unknown => defaultOptionValues(decl)

const observeClassifications = (decl: LocalOptionsDeclaration): unknown =>
  VALUE_GRID.map((values) => classificationOpen('xx.building_permit', values, decl))

const observeProvisionKinds = (decl: LocalOptionsDeclaration): unknown =>
  VALUE_GRID.map((values) => provisionKindOpen('building_code', values, decl))

const observeIssues = (decl: LocalOptionsDeclaration): unknown =>
  BODIES.map((body) => localOptionIssues(body, decl))

function declarationProbe(
  mutate: (decl: LocalOptionsDeclaration) => LocalOptionsDeclaration,
  observe: (decl: LocalOptionsDeclaration) => unknown,
): FieldProbe {
  return probe<LocalOptionsDeclaration>({
    base: () => XX_LOCAL_OPTIONS,
    mutate,
    observe: (decl) => observe(decl),
  })
}

const modelProbe = (mutate: (decl: LocalOptionsDeclaration) => LocalOptionsDeclaration) =>
  declarationProbe(mutate, observeModel)

const issuesProbe = (mutate: (decl: LocalOptionsDeclaration) => LocalOptionsDeclaration) =>
  declarationProbe(mutate, observeIssues)

function requiresProbe(
  key: string,
  prepare: LocalOptionCondition,
  mutate: (condition: LocalOptionCondition) => LocalOptionCondition,
): FieldProbe {
  const withRequires = (decl: LocalOptionsDeclaration, requires: LocalOptionCondition) =>
    mapOption(decl, key, (option) => ({ ...option, requires }))
  const requiresOf = (decl: LocalOptionsDeclaration): LocalOptionCondition =>
    decl.options.find((option) => option.key === key)?.requires ?? prepare
  return probe<LocalOptionsDeclaration>({
    base: () => XX_LOCAL_OPTIONS,
    prepare: (decl) => withRequires(decl, prepare),
    mutate: (decl) => withRequires(decl, mutate(requiresOf(decl))),
    observe: (decl) => observeIssues(decl),
  })
}

export function localOptionProbes(): Record<string, FieldProbe> {
  return {
    'local_option.help': modelProbe((decl) =>
      mapOption(decl, CODE_KEY, (option) => ({ ...option, help: 'Ask the state first.' })),
    ),
    'local_option.requires.option': requiresProbe(
      CODE_KEY,
      { option: PERMITS_KEY, is: true },
      () => ({ option: CODE_KEY, is: true }),
    ),
    'local_option.requires.is': requiresProbe(CODE_KEY, { option: PERMITS_KEY, is: true }, () => ({
      option: PERMITS_KEY,
      is: false,
    })),
    'local_option.requires.in': requiresProbe(
      PERMITS_KEY,
      { option: CODE_KEY, in: ['xx.code.a'] },
      () => ({ option: CODE_KEY, in: ['xx.code.b'] }),
    ),
    'local_option.key': modelProbe((decl) =>
      mapOption(decl, CODE_KEY, (option) => ({ ...option, key: 'xx.code_renamed' })),
    ),
    'local_option.label': modelProbe((decl) =>
      mapOption(decl, CODE_KEY, (option) => ({ ...option, label: 'Vellmora code in force' })),
    ),
    'local_option.historyLabel': declarationProbe(
      (decl) =>
        mapOption(decl, CODE_KEY, (option) => ({
          ...option,
          historyLabel: 'Vellmora code choice',
        })),
      observeHistoryLabels,
    ),
    'local_option.citation.label': modelProbe((decl) =>
      mapOption(decl, CODE_KEY, (option) => ({
        ...option,
        citation: { ...option.citation, label: 'Vellmora Permit Act 9' },
      })),
    ),
    'local_option.citation.url': modelProbe((decl) =>
      mapOption(decl, CODE_KEY, (option) => ({
        ...option,
        citation: { ...option.citation, url: null },
      })),
    ),
    'local_option.default': declarationProbe(
      (decl) => mapChoice(decl, (option) => ({ ...option, default: 'xx.code.b' })),
      observeDefaults,
    ),
    'local_option.choices.key': modelProbe((decl) =>
      mapChoice(decl, (option) => ({
        ...option,
        choices: option.choices.map((choice) => ({ ...choice, key: `${choice.key}.renamed` })),
      })),
    ),
    'local_option.choices.label': modelProbe((decl) =>
      mapChoice(decl, (option) => ({
        ...option,
        choices: option.choices.map((choice) => ({ ...choice, label: `${choice.label} revised` })),
      })),
    ),
    'local_option.none.label': modelProbe((decl) =>
      mapChoice(decl, (option) => ({ ...option, none: { label: 'No Vellmora code adopted' } })),
    ),
    'local_option.gates.classifications': declarationProbe(
      (decl) =>
        mapChoice(decl, (option) => ({
          ...option,
          gates: { ...option.gates, classifications: ['xx.building_permit'] },
        })),
      observeClassifications,
    ),
    'local_option.gates.provisionKinds': declarationProbe(
      (decl) =>
        mapOption(decl, PERMITS_KEY, (option) => ({
          ...option,
          gates: { ...option.gates, provisionKinds: ['building_code'] },
        })),
      observeProvisionKinds,
    ),
    'town_fact.key': issuesProbe((decl) => mapFact(decl, (fact) => ({ ...fact, key: 'xx.homes' }))),
    'town_fact.label': modelProbe((decl) =>
      mapFact(decl, (fact) => ({ ...fact, label: 'Households on the grand list' })),
    ),
    'town_fact.historyLabel': declarationProbe(
      (decl) => mapFact(decl, (fact) => ({ ...fact, historyLabel: 'Homes on the roll' })),
      observeHistoryLabels,
    ),
    'local_option_constraint.fact': issuesProbe((decl) =>
      mapConstraint(decl, (constraint) => ({ ...constraint, fact: 'xx.homes' })),
    ),
    'local_option_constraint.above': issuesProbe((decl) =>
      mapConstraint(decl, (constraint) => ({ ...constraint, above: 4500 })),
    ),
    'local_option_constraint.option': issuesProbe((decl) =>
      mapConstraint(decl, (constraint) => ({ ...constraint, option: PERMITS_KEY })),
    ),
    'local_option_constraint.mustBe': issuesProbe((decl) =>
      mapConstraint(decl, (constraint) => ({ ...constraint, mustBe: 'xx.code.a' })),
    ),
    'local_option_constraint.refusal': issuesProbe((decl) =>
      mapConstraint(decl, (constraint) => ({ ...constraint, refusal: 'a different refusal' })),
    ),
  }
}
