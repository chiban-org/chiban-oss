'use client'

import { AddressAreaField } from '@/components/address/AddressAreaField'
import { Input } from '@/components/config/primitives'
import { Legend } from '@/components/ui/legend'
import { LOCAL_OFFICIALS_LINE } from '@/features/abutters/agencies'
import type { Contact, RegionalContactsBody } from '@/features/boards/regionalContactsSchema'
import type { EditorAgency } from '@/features/config/editorContext'

interface LocalOfficialsProps {
  body: RegionalContactsBody
  agencies: readonly EditorAgency[]
  onChange: (next: RegionalContactsBody) => void
}

export function ContactFields({
  label,
  contact,
  onChange,
}: {
  label: string
  contact: Contact | null
  onChange: (next: Contact | null) => void
}) {
  const current = contact ?? { name: '', mailingAddress: '' }
  const set = (next: Partial<Contact>) => {
    const merged = { ...current, ...next }
    onChange(merged.name === '' && merged.mailingAddress === '' ? null : merged)
  }
  return (
    <fieldset className="grid gap-3 rounded-md border p-3">
      <Legend bordered>{label}</Legend>
      <Input label="Name" value={current.name} onChange={(e) => set({ name: e.target.value })} />
      <AddressAreaField
        label="Mailing address"
        rows={3}
        value={current.mailingAddress}
        onValue={(mailingAddress) => set({ mailingAddress })}
      />
    </fieldset>
  )
}

export function LocalOfficials({ body, agencies, onChange }: LocalOfficialsProps) {
  const local = agencies.filter((agency) => agency.scope === 'local')
  if (local.length === 0) return null
  return (
    <section aria-labelledby="local-officials" data-plain className="space-y-3">
      <h2 id="local-officials" className="text-lg">
        Local officials
      </h2>
      <p className="text-sm text-muted-foreground">{LOCAL_OFFICIALS_LINE}</p>
      {local.map((agency) => (
        <ContactFields
          key={agency.key}
          label={agency.label}
          contact={body.agencies[agency.key] ?? null}
          onChange={(contact) =>
            onChange({ ...body, agencies: { ...body.agencies, [agency.key]: contact } })
          }
        />
      ))}
    </section>
  )
}
