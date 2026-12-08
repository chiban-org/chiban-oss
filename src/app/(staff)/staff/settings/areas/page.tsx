import type { Metadata } from 'next'
import { ActionForm } from '@/components/ActionForm'
import { SettingsHeader } from '@/components/settings/SettingsHeader'
import { SelectField, TextField } from '@/components/staff/fields'
import { NoPermission } from '@/components/staff/NoPermission'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  type AreaGroup,
  type AreaParcel,
  areaGroups,
  parcelsMatching,
} from '@/features/areas/areaView'
import { declaredAreas } from '@/features/areas/parcelAreas'
import { hasCapability } from '@/features/authz/capabilities'
import { townToday } from '@/features/town/today'
import { formatCivilDate } from '@/lib/formatDate'
import { requireStaffContext } from '@/server/requireStaff'
import { assignAreaAction } from './actions'

export const metadata: Metadata = { title: 'Jurisdiction areas' }

export const dynamic = 'force-dynamic'

const LEAD =
  'The areas state law draws inside and around the town, such as land the town governs outside its limits. Each area takes only some kinds of application, and a case keeps the area its parcel was in on the day it was filed.'

const MIN_QUERY = 2

function labelOf(key: string): string {
  return declaredAreas().find((a) => a.key === key)?.label ?? key
}

function citationOf(key: string): string | null {
  return declaredAreas().find((a) => a.key === key)?.citation?.label ?? null
}

function parcelName(p: AreaParcel): string {
  return p.displayId === '' ? p.address : `${p.address}, parcel ${p.displayId}`
}

const DEFAULT_AREA_LINE = 'Every parcel not listed under another area is in this one.'

function AreaParcels({ group }: { group: AreaGroup }) {
  if (group.parcels.length === 0) {
    return group.isDefault ? null : <p>No parcels are in this area.</p>
  }
  return (
    <ul>
      {group.parcels.map((p) => (
        <li key={p.parcelId}>
          {p.validFrom === null
            ? parcelName(p)
            : `${parcelName(p)}, from ${formatCivilDate(p.validFrom)}`}
        </li>
      ))}
    </ul>
  )
}

function AreaCitation({ areaKey }: { areaKey: string }) {
  const citation = citationOf(areaKey)
  return citation === null ? null : <p className="mb-2 text-sm text-muted-foreground">{citation}</p>
}

function AreaList({ group }: { group: AreaGroup }) {
  return (
    <section aria-label={group.label} className="mt-6">
      <h2>{group.label}</h2>
      <AreaCitation areaKey={group.key} />
      {group.isDefault ? <p>{DEFAULT_AREA_LINE}</p> : null}
      <AreaParcels group={group} />
    </section>
  )
}

function AssignForm({ parcel, today }: { parcel: AreaParcel; today: string }) {
  const options = declaredAreas().map((a) => [a.key, a.label] as const)
  return (
    <li className="py-3">
      <p className="m-0 font-semibold">{`${parcelName(parcel)}: ${labelOf(parcel.areaKind)}`}</p>
      <ActionForm
        action={assignAreaAction}
        submitLabel="Save area"
        submitAccessibleLabel={`Save the area for ${parcelName(parcel)}`}
      >
        <input type="hidden" name="parcelId" value={parcel.parcelId} />
        <SelectField
          label="Area"
          name="areaKind"
          options={options}
          defaultValue={parcel.areaKind}
        />
        <SplitAreas split={parcel.splitAreas} />
        <TextField
          label="In the area from"
          name="validFrom"
          type="date"
          defaultValue={today}
          required
        />
      </ActionForm>
    </li>
  )
}

function SplitAreas({ split }: { split: readonly string[] }) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-medium">Also partly in</legend>
      <p className="m-0 text-sm text-muted-foreground">
        Tick each other area a boundary runs through this parcel into. A case on it can then elect
        which area's rules it is reviewed under.
      </p>
      {declaredAreas().map((a) => (
        <label key={a.key} className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="splitAreas"
            value={a.key}
            defaultChecked={split.includes(a.key)}
          />
          {a.label}
        </label>
      ))}
    </fieldset>
  )
}

function SearchForm({ q }: { q: string }) {
  return (
    <form method="get" className="flex flex-wrap items-end gap-3">
      <div className="space-y-1.5">
        <Label htmlFor="area-parcel-search">Find a parcel by address, owner, or parcel ID</Label>
        <Input id="area-parcel-search" name="q" defaultValue={q} />
      </div>
      <Button type="submit">Search</Button>
    </form>
  )
}

export default async function AreasPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>
}) {
  const ctx = await requireStaffContext()
  if (!(await hasCapability(ctx.db, ctx.actor.userId, 'config.edit', ctx.signal))) {
    return <NoPermission title="Jurisdiction areas" action="change town settings" />
  }
  if (declaredAreas().length === 0) {
    return (
      <main>
        <SettingsHeader title="Jurisdiction areas" lead={LEAD} />
        <p>State law here draws no areas, so every parcel takes every kind of application.</p>
      </main>
    )
  }
  const q = ((await searchParams).q ?? '').trim()
  const today = await townToday(ctx.db, new Date(), ctx.signal)
  const [groups, found] = await Promise.all([
    areaGroups(ctx.db),
    q.length >= MIN_QUERY ? parcelsMatching(ctx.db, q, today, ctx.signal) : Promise.resolve([]),
  ])
  return (
    <main>
      <SettingsHeader title="Jurisdiction areas" lead={LEAD} />
      <section aria-label="Move a parcel" className="max-w-xl">
        <h2>Move a parcel to another area</h2>
        <SearchForm q={q} />
        {q.length >= MIN_QUERY && found.length === 0 ? <p>No parcels match that search.</p> : null}
        <ul className="list-none divide-y p-0">
          {found.map((p) => (
            <AssignForm key={p.parcelId} parcel={p} today={today} />
          ))}
        </ul>
      </section>
      {groups.map((g) => (
        <AreaList key={g.key} group={g} />
      ))}
    </main>
  )
}
