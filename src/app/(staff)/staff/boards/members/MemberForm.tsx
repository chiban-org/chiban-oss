import { ActionForm } from '@/components/ActionForm'
import { FormDialog, RowEditDialog } from '@/components/FormDialog'
import { SelectField, TextField } from '@/components/staff/fields'
import type { BoardOption, MemberRow } from '@/features/boards/membersView'
import { inviteMemberAction, updateMemberAction } from './actions'

const ROLES = [
  ['member', 'Member'],
  ['chair', 'Chair'],
  ['vice_chair', 'Vice chair'],
  ['alternate', 'Alternate'],
  ['clerk', 'Clerk'],
] as const

export interface MemberSeat {
  seatClass: string | null
  extraterritorial: boolean
}

type SeatClassOption = readonly [string, string]

interface MemberFieldsProps {
  current?: MemberRow
  today: string
  boards: readonly BoardOption[]
}

const EXTRATERRITORIAL = [
  ['no', 'No'],
  ['yes', 'Yes'],
] as const

function SeatFields({
  seatClasses,
  seat,
}: {
  seatClasses: readonly SeatClassOption[]
  seat: MemberSeat | undefined
}) {
  if (seatClasses.length === 0 || seat === undefined) return null
  return (
    <>
      <SelectField
        label="Seat class"
        name="seatClass"
        options={[['', 'No seat class'], ...seatClasses]}
        defaultValue={seat.seatClass ?? ''}
      />
      <SelectField
        label="Extraterritorial member"
        name="extraterritorial"
        options={EXTRATERRITORIAL}
        defaultValue={seat.extraterritorial ? 'yes' : 'no'}
        hint="An extraterritorial member votes only on land in the extraterritorial area."
      />
    </>
  )
}

function withCurrentBoard(boards: readonly BoardOption[], row: MemberRow): readonly BoardOption[] {
  return boards.some(([id]) => id === row.boardId)
    ? boards
    : [[row.boardId, row.boardName], ...boards]
}

function MemberFields({ current, today, boards }: MemberFieldsProps) {
  return (
    <>
      <TextField label="Name" name="displayName" defaultValue={current?.name} required />
      <TextField
        label="Email address"
        name="email"
        type="email"
        defaultValue={current?.email}
        required
      />
      <SelectField label="Board" name="boardId" options={boards} defaultValue={current?.boardId} />
      <SelectField
        label="Role on the board"
        name="title"
        options={ROLES}
        defaultValue={current?.title}
      />
      <TextField
        label="Term starts"
        name="termStart"
        type="date"
        defaultValue={current?.termStart ?? today}
        required
      />
      <TextField
        label="Term ends"
        name="termEnd"
        type="date"
        defaultValue={current?.termEnd ?? undefined}
        hint="Leave blank if there is no end date."
      />
    </>
  )
}

export function AddMember({ today, boards }: { today: string; boards: readonly BoardOption[] }) {
  return (
    <FormDialog
      label="Add member"
      title="Add a board member"
      description="They are emailed how to sign in."
      variant="default"
    >
      <ActionForm action={inviteMemberAction} submitLabel="Add member" className="max-w-md">
        <MemberFields today={today} boards={boards} />
      </ActionForm>
    </FormDialog>
  )
}

export function EditMember({
  row,
  today,
  boards,
  seatClasses = [],
  seat,
}: {
  row: MemberRow
  today: string
  boards: readonly BoardOption[]
  seatClasses?: readonly SeatClassOption[]
  seat?: MemberSeat
}) {
  return (
    <RowEditDialog
      record={row.name}
      title={`Edit ${row.name}`}
      description="A new name or email applies to every board this person sits on."
    >
      <ActionForm action={updateMemberAction} submitLabel="Save changes" className="max-w-md">
        <input type="hidden" name="membershipId" value={row.membershipId} />
        <MemberFields current={row} today={today} boards={withCurrentBoard(boards, row)} />
        <SeatFields seatClasses={seatClasses} seat={seat} />
      </ActionForm>
    </RowEditDialog>
  )
}
