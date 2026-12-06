import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import type { PanelDecider } from '@/features/lifecycle/panel/moveDeciders'

export function DeciderSelect({ deciders }: { deciders: readonly PanelDecider[] }) {
  if (deciders.length === 0) return null
  return (
    <label className="mb-4 grid max-w-xl gap-1 text-sm">
      Decided by
      <NativeSelect name="decidedBy" defaultValue="">
        <NativeSelectOption value="">Me</NativeSelectOption>
        {deciders.map((d) => (
          <NativeSelectOption key={d.userId} value={d.userId}>
            {d.name}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </label>
  )
}
