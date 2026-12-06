import type { ChoiceOption, LocalOption, LocalOptionsDeclaration } from '@/features/packs/schema'
import { lowerFirst } from '@/lib/words'

interface OptionCitation {
  label: string
  url: string | null
}

interface OptionGuidance {
  help: string | null
  requires: { label: string } | null
}

export type LocalOptionField =
  | ({ kind: 'on_off'; name: string; label: string; citation: OptionCitation } & OptionGuidance)
  | ({
      kind: 'choice'
      name: string
      label: string
      citation: OptionCitation
      choices: { key: string; label: string }[]
      noneLabel: string | null
      fixed: boolean
    } & OptionGuidance)
  | { kind: 'fact'; name: string; label: string; choices?: { key: string; label: string }[] }

function adoptable(option: ChoiceOption): boolean {
  if (option.choices.length > 1) return true
  return option.choices.length === 1 && option.none !== null && option.default === null
}

function guidance(option: LocalOption, decl: LocalOptionsDeclaration): OptionGuidance {
  const parent =
    option.requires === undefined
      ? undefined
      : decl.options.find((candidate) => candidate.key === option.requires?.option)
  return {
    help: option.help ?? null,
    requires: parent === undefined ? null : { label: parent.label },
  }
}

export function localOptionEditorModel(decl: LocalOptionsDeclaration): LocalOptionField[] {
  const options = decl.options.map((option): LocalOptionField => {
    const name = `values.${option.key}`
    if (option.kind === 'on_off') {
      return {
        kind: 'on_off',
        name,
        label: option.label,
        citation: option.citation,
        ...guidance(option, decl),
      }
    }
    return {
      kind: 'choice',
      name,
      label: option.label,
      citation: option.citation,
      ...guidance(option, decl),
      choices: option.choices.map((choice) => ({ key: choice.key, label: choice.label })),
      noneLabel: option.none === null ? null : option.none.label,
      fixed: !adoptable(option),
    }
  })
  const facts = decl.townFacts.map(
    (fact): LocalOptionField => ({
      kind: 'fact',
      name: `facts.${fact.key}`,
      label: fact.label,
      ...(fact.choices === undefined
        ? {}
        : { choices: fact.choices.map((choice) => ({ key: choice.key, label: choice.label })) }),
    }),
  )
  return [...options, ...facts]
}

export function localOptionNoun(
  decl: LocalOptionsDeclaration,
  path: readonly PropertyKey[],
): string | undefined {
  const field = localOptionEditorModel(decl).find((candidate) => candidate.name === path.join('.'))
  if (field === undefined) return undefined
  if (field.kind === 'on_off') return `whether ${lowerFirst(field.label)}`
  if (field.kind === 'choice') return `the ${lowerFirst(field.label)}`
  return `the number of ${field.label.toLowerCase()}`
}
