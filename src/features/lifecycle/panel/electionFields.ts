import type { FormField } from '@/features/forms/formSchema'
import type { AvailableMove } from '@/features/lifecycle/runner/types'
import { choiceFieldKey } from '@/features/lifecycle/steps/electVersion'
import { SETTING_KINDS, type SettingKind } from '@/features/packs/schema/vesting'
import type { Electing } from '@/features/vesting/electionChoices'
import { electionOptions } from '@/features/vesting/electionOptions'

function kindOfField(key: string): SettingKind | null {
  return SETTING_KINDS.find((kind) => choiceFieldKey(kind) === key) ?? null
}

export async function withElectionOptions(
  e: Electing,
  move: AvailableMove,
  fields: FormField[],
): Promise<FormField[]> {
  if (move.stepType !== 'elect_version') return fields
  const out: FormField[] = []
  for (const field of fields) {
    const kind = kindOfField(field.key)
    out.push(kind === null ? field : { ...field, options: await electionOptions(e, kind) })
  }
  return out
}
