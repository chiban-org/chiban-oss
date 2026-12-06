import type { FormValue } from '@/components/forms/choiceControls'
import type { FormBody } from '@/features/forms/formSchema'
import type { PanelMove } from '@/features/lifecycle/panel/panelMoves'

export function initialMoveValues(move: PanelMove): Record<string, FormValue> {
  const values: Record<string, FormValue> = {}
  for (const field of move.fields) {
    const given = move.defaults[field.key]
    if (given !== undefined) values[field.key] = given
  }
  return values
}

export function moveFormBody(move: PanelMove): FormBody {
  return { key: move.transitionKey, label: move.label, fields: move.fields }
}

export function moveDateLimits(move: PanelMove) {
  return {
    [move.dateKey]: {
      ...(move.earliestOn === null ? {} : { min: move.earliestOn }),
      max: move.latestOn,
    },
  }
}
