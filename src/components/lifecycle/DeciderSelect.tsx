import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import type { PanelDecider } from '@/features/lifecycle/panel/moveDeciders'
import { slotChoiceValue } from '@/features/slots/slotChoices'

function valueOf(d: PanelDecider): string {
  return d.kind === 'slot' ? slotChoiceValue(d.bindingId) : d.userId
}

export function DeciderSelect({ deciders }: { deciders: readonly PanelDecider[] }) {
  if (deciders.length === 0) return null
  const onlySlots = deciders.every((d) => d.kind === 'slot')
  const first = deciders[0]
  return (
    <label className="mb-4 grid max-w-xl gap-1 text-sm">
      Decided by
      <NativeSelect
        name="decidedBy"
        defaultValue={onlySlots && first !== undefined ? valueOf(first) : ''}
      >
        {onlySlots ? null : <NativeSelectOption value="">Me</NativeSelectOption>}
        {deciders.map((d) => (
          <NativeSelectOption key={valueOf(d)} value={valueOf(d)}>
            {d.name}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </label>
  )
}
