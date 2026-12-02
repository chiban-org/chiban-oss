import type { Metadata } from 'next'
import { ActionForm } from '@/components/ActionForm'
import { SettingsHeader } from '@/components/settings/SettingsHeader'
import { CheckField, TextField } from '@/components/staff/fields'
import { NoPermission } from '@/components/staff/NoPermission'
import { hasCapability } from '@/features/authz/capabilities'
import { loadOfficeClosuresView } from '@/features/officeClosures/closuresView'
import { townToday } from '@/features/town/today'
import { formatCivilDate } from '@/lib/formatDate'
import { requireStaffContext } from '@/server/requireStaff'
import {
  addClosureAction,
  addTownLegalHolidayAction,
  removeClosureAction,
  removeTownLegalHolidayAction,
  setHolidayObservedAction,
} from './actions'

export const metadata: Metadata = { title: 'Office closures' }

export const dynamic = 'force-dynamic'

export default async function OfficeClosuresPage() {
  const ctx = await requireStaffContext()
  if (!(await hasCapability(ctx.db, ctx.actor.userId, 'config.edit', ctx.signal))) {
    return <NoPermission title="Office closures" action="change town settings" />
  }
  const today = await townToday(ctx.db, new Date(), ctx.signal)
  const view = await loadOfficeClosuresView(ctx.db, today, ctx.signal)
  return (
    <main>
      <SettingsHeader
        title="Office closures"
        lead="Days the town office is closed beyond what state law closes. Chiban skips them when it works out deadlines and inspection dates."
      />
      <section aria-label="Holidays the office may observe" className="mb-8 max-w-xl">
        <h2>Holidays</h2>
        {view.optionalHolidays.length === 0 ? (
          <p>State law closes the office on every holiday Chiban knows.</p>
        ) : (
          view.optionalHolidays.map((holiday) => (
            <div key={holiday.key} className="mb-4 rounded-md border p-3">
              <h3>{holiday.name}</h3>
              <p>{`Next on ${formatCivilDate(holiday.nextDate)}. ${holiday.citation}`}</p>
              <ActionForm
                action={setHolidayObservedAction}
                submitLabel="Save"
                submitAccessibleLabel={`Save whether the office closes on ${holiday.name}`}
              >
                <input type="hidden" name="holidayKey" value={holiday.key} />
                <CheckField
                  name="observed"
                  label={`Observe ${holiday.name}`}
                  defaultChecked={holiday.observed}
                />
              </ActionForm>
            </div>
          ))
        )}
      </section>
      <section aria-label="Days the office is closed" className="max-w-xl">
        <h2>Closed days</h2>
        {view.closures.length === 0 ? (
          <p>No closed days have been added.</p>
        ) : (
          <ul className="mb-4 grid gap-2">
            {view.closures.map((closure) => (
              <li
                key={closure.id}
                className="flex items-center justify-between gap-3 rounded-md border p-3"
              >
                <span>{`${formatCivilDate(closure.closedOn)}, ${closure.reason}`}</span>
                <ActionForm
                  action={removeClosureAction}
                  submitLabel="Remove"
                  submitAccessibleLabel={`Remove the closure on ${formatCivilDate(closure.closedOn)}`}
                  confirm={{
                    title: `Remove the closure on ${formatCivilDate(closure.closedOn)}?`,
                    body: 'Deadlines that were already moved stay where they are. Only new deadlines count that day as an open day.',
                    confirmLabel: 'Remove closure',
                  }}
                  compact
                >
                  <input type="hidden" name="closureId" value={closure.id} />
                </ActionForm>
              </li>
            ))}
          </ul>
        )}
        <p>Removing a closure does not bring back a day for deadlines that were already running.</p>
        <h3>Add a closed day</h3>
        <ActionForm action={addClosureAction} submitLabel="Add closed day">
          <TextField label="Day" name="closedOn" type="date" required />
          <TextField label="Reason" name="reason" required hint="For example, snow day." />
        </ActionForm>
      </section>
      {view.offersLegalHolidays ? (
        <section aria-label="Legal holidays the town adds" className="mt-8 max-w-xl">
          <h2>Legal holidays the town adds</h2>
          <p>
            A day the Governor proclaims counts like a statutory legal holiday. Chiban skips it when
            it works out deadlines.
          </p>
          {view.townLegalHolidays.length === 0 ? null : (
            <ul className="mb-4 grid gap-2">
              {view.townLegalHolidays.map((holiday) => (
                <li
                  key={holiday.id}
                  className="flex items-center justify-between gap-3 rounded-md border p-3"
                >
                  <span>
                    {`${formatCivilDate(holiday.closedOn)}, ${holiday.reason}`}
                    {holiday.closesBooking ? ', closed for inspection booking' : ''}
                  </span>
                  <ActionForm
                    action={removeTownLegalHolidayAction}
                    submitLabel="Remove"
                    submitAccessibleLabel={`Remove the legal holiday on ${formatCivilDate(holiday.closedOn)}`}
                    confirm={{
                      title: `Remove the legal holiday on ${formatCivilDate(holiday.closedOn)}?`,
                      body: 'Deadlines that were already moved stay where they are. Only new deadlines count that day as an open day.',
                      confirmLabel: 'Remove legal holiday',
                    }}
                    compact
                  >
                    <input type="hidden" name="closureId" value={holiday.id} />
                  </ActionForm>
                </li>
              ))}
            </ul>
          )}
          <h3>Add a legal holiday</h3>
          <ActionForm action={addTownLegalHolidayAction} submitLabel="Add legal holiday">
            <TextField label="Day" name="closedOn" type="date" required />
            <TextField
              label="Reason"
              name="reason"
              required
              hint="For example, a day of thanksgiving."
            />
            <CheckField name="closesBooking" label="Closed for inspection booking" />
          </ActionForm>
        </section>
      ) : null}
    </main>
  )
}
