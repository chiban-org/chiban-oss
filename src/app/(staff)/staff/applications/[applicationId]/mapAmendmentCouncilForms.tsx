import { ActionForm } from '@/components/ActionForm'
import { TextField } from '@/components/staff/fields'
import type { CouncilHearingLine } from '@/features/mapAmendments/councilPanelView'
import {
  markCouncilHearingHeldAction,
  moveCouncilHearingAction,
  recordTransmittalAction,
  scheduleCouncilHearingAction,
} from './mapAmendmentCouncilActions'

export function TransmittalForm({
  applicationId,
  today,
}: {
  applicationId: string
  today: string
}) {
  return (
    <ActionForm
      action={recordTransmittalAction}
      submitLabel="Record the transmittal"
      className="max-w-md"
    >
      <input type="hidden" name="applicationId" value={applicationId} />
      <TextField
        label="Date sent to the legislative body"
        name="transmittedOn"
        type="date"
        defaultValue={today}
        max={today}
        required
      />
    </ActionForm>
  )
}

export function CouncilHearingForm({ applicationId }: { applicationId: string }) {
  return (
    <ActionForm
      action={scheduleCouncilHearingAction}
      submitLabel="Set the council hearing"
      className="max-w-md"
    >
      <input type="hidden" name="applicationId" value={applicationId} />
      <TextField label="Date of the council hearing" name="hearingOn" type="date" required />
      <TextField
        label="Start time of the council hearing"
        name="startsAt"
        type="time"
        hint="In the town time zone. The mailed notices state it."
        required
      />
      <TextField
        label="Place of the council hearing"
        name="location"
        hint="The mailed notices state it."
        required
      />
    </ActionForm>
  )
}

export function ScheduledCouncilHearing({
  hearing,
  today,
}: {
  hearing: CouncilHearingLine
  today: string
}) {
  return (
    <>
      <ActionForm action={moveCouncilHearingAction} submitLabel="Move the council hearing">
        <input type="hidden" name="legislativeHearingId" value={hearing.id} />
        <TextField label="New date of the council hearing" name="hearingOn" type="date" required />
        <TextField
          label="New start time of the council hearing"
          name="startsAt"
          type="time"
          defaultValue={hearing.startsAt ?? undefined}
          hint="In the town time zone. The mailed notices state it."
          required
        />
        <TextField
          label="New place of the council hearing"
          name="location"
          defaultValue={hearing.location ?? undefined}
          hint="The mailed notices state it."
          required
        />
      </ActionForm>
      <ActionForm
        action={markCouncilHearingHeldAction}
        submitLabel="Record the council hearing as held"
      >
        <input type="hidden" name="legislativeHearingId" value={hearing.id} />
        <TextField
          label="Date held"
          name="heldOn"
          type="date"
          defaultValue={hearing.hearingOn}
          max={today}
          required
        />
      </ActionForm>
    </>
  )
}
