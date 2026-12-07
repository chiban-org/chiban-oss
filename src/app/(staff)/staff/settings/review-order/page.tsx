import type { Metadata } from 'next'
import { ActionForm } from '@/components/ActionForm'
import { SettingsHeader } from '@/components/settings/SettingsHeader'
import { CheckField } from '@/components/staff/fields'
import { NoPermission } from '@/components/staff/NoPermission'
import { hasCapability } from '@/features/authz/capabilities'
import { getPublished } from '@/features/config/store'
import { orderingPairs } from '@/features/slots/orderingForm'
import type { OrderingSlotsBody } from '@/features/slots/slotSettings'
import { requireStaffContext } from '@/server/requireStaff'
import { publishReviewOrderAction } from './actions'

export const metadata: Metadata = { title: 'Combined review order' }

export const dynamic = 'force-dynamic'

export default async function ReviewOrderPage() {
  const ctx = await requireStaffContext()
  if (!(await hasCapability(ctx.db, ctx.actor.userId, 'config.edit', ctx.signal))) {
    return <NoPermission title="Combined review order" action="change town settings" />
  }
  const pairs = orderingPairs()
  const published = await getPublished(ctx.db, 'ordering_slots', 'default', ctx.signal)
  const constraints = (published?.body as OrderingSlotsBody | undefined)?.constraints ?? []
  const chosen = (name: string) =>
    constraints.some((c) => `${c.slot}|${c.before}|${c.after}` === name)
  return (
    <main>
      <SettingsHeader
        title="Combined review order"
        lead="Where state law lets the town order the reviews of one project, tick which review must decide before another may decide. Reviews with no order may decide in any order."
      />
      {pairs.length === 0 ? (
        <p>State law leaves no review order for the town to set.</p>
      ) : (
        <ActionForm action={publishReviewOrderAction} submitLabel="Publish" className="max-w-xl">
          {pairs.map((p) => (
            <CheckField
              key={p.name}
              name={p.name}
              label={`${p.before.label} decides before ${p.after.label} (${p.slot.label})`}
              defaultChecked={chosen(p.name)}
            />
          ))}
        </ActionForm>
      )}
    </main>
  )
}
