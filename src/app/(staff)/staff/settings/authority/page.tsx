import type { Metadata } from 'next'
import { ActionForm } from '@/components/ActionForm'
import { SettingsHeader } from '@/components/settings/SettingsHeader'
import { SelectField, TextField } from '@/components/staff/fields'
import { NoPermission } from '@/components/staff/NoPermission'
import { hasCapability } from '@/features/authz/capabilities'
import { activeBoards } from '@/features/boards/townBoards'
import { getPublished } from '@/features/config/store'
import { type AuthorityRow, authorityRows } from '@/features/slots/authorityForm'
import type { AuthorityBinding, AuthoritySlotsBody } from '@/features/slots/slotSettings'
import { requireStaffContext } from '@/server/requireStaff'
import { publishAuthorityAction } from './actions'

export const metadata: Metadata = { title: 'Deciding authorities' }

export const dynamic = 'force-dynamic'

type BoardOption = readonly [string, string]

function boardOptions(row: AuthorityRow, boards: { id: string; kind: string; name: string }[]) {
  const allowed = boards.filter((b) => row.slot.boardTypes.includes(b.kind))
  return [['', 'No board yet'] as BoardOption, ...allowed.map((b): BoardOption => [b.id, b.name])]
}

function RowFields({
  row,
  boards,
  current,
}: {
  row: AuthorityRow
  boards: { id: string; kind: string; name: string }[]
  current: AuthorityBinding | undefined
}) {
  const heading = row.area === null ? row.slot.label : `${row.slot.label}, ${row.area.label}`
  const effects = row.slot.legalEffects ?? []
  return (
    <fieldset className="mb-6 rounded-md border p-3">
      <legend>{heading}</legend>
      <p className="mb-2 text-sm text-muted-foreground">{row.slot.citation.label}</p>
      <SelectField
        label="Board"
        name={`${row.name}|board`}
        defaultValue={current?.boardId ?? ''}
        options={boardOptions(row, boards)}
      />
      {effects.length === 0 ? null : (
        <SelectField
          label="Legal effect"
          name={`${row.name}|effect`}
          defaultValue={current?.legalEffect ?? ''}
          options={[['', 'Choose'], ...effects.map((e): BoardOption => [e.key, e.label])]}
        />
      )}
      <TextField
        label="Bylaw that names the board"
        name={`${row.name}|bylawTitle`}
        defaultValue={current?.bylaw.title ?? ''}
      />
      <TextField
        label="Bylaw adopted on"
        name={`${row.name}|bylawAdoptedOn`}
        type="date"
        defaultValue={current?.bylaw.adoptedOn ?? ''}
      />
    </fieldset>
  )
}

export default async function AuthorityPage() {
  const ctx = await requireStaffContext()
  if (!(await hasCapability(ctx.db, ctx.actor.userId, 'config.edit', ctx.signal))) {
    return <NoPermission title="Deciding authorities" action="change town settings" />
  }
  const rows = authorityRows()
  const boards = await activeBoards(ctx.db)
  const published = await getPublished(ctx.db, 'authority_slots', 'default', ctx.signal)
  const body = published?.body as AuthoritySlotsBody | undefined
  const currentOf = (row: AuthorityRow) =>
    body?.bindings.find((b) => b.slot === row.slot.key && b.area === (row.area?.key ?? null))
  return (
    <main>
      <SettingsHeader
        title="Deciding authorities"
        lead="Where state law lets the town choose which board decides, name the board and the bylaw that names it. A change applies to applications filed after it is published."
      />
      {rows.length === 0 ? (
        <p>State law leaves no deciding authority for the town to choose.</p>
      ) : (
        <ActionForm action={publishAuthorityAction} submitLabel="Publish" className="max-w-xl">
          {rows.map((row) => (
            <RowFields key={row.name} row={row} boards={boards} current={currentOf(row)} />
          ))}
        </ActionForm>
      )}
    </main>
  )
}
