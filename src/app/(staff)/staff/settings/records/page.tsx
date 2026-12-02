import type { Metadata } from 'next'
import { ActionForm } from '@/components/ActionForm'
import { SettingsHeader } from '@/components/settings/SettingsHeader'
import { CheckField } from '@/components/staff/fields'
import { NoPermission } from '@/components/staff/NoPermission'
import { residencyRule } from '@/features/rtk/residency'
import { mayOpen } from '@/features/staffNav/navItems'
import { loadNavViewer } from '@/features/staffNav/viewer'
import { getTownSettings } from '@/features/town/settings'
import { requireStaffContext } from '@/server/requireStaff'
import { setResidencyStatementAction } from './actions'

export const metadata: Metadata = { title: 'Records requests' }

export const dynamic = 'force-dynamic'

export default async function RecordsSettingsPage() {
  const ctx = await requireStaffContext()
  const rule = residencyRule()
  if (
    rule === null ||
    !mayOpen('/staff/settings/records', await loadNavViewer(ctx.db, ctx.actor, ctx.signal))
  ) {
    return <NoPermission title="Records requests" action="change records request settings" />
  }
  const town = await getTownSettings(ctx.db, ctx.signal)
  const required = town.ok && town.value.records.requireResidencyStatement
  return (
    <main>
      <SettingsHeader
        title="Records requests"
        lead="How the online records request form treats the requester's residency."
      />
      <ActionForm action={setResidencyStatementAction} submitLabel="Save" variant="default">
        <CheckField
          name="required"
          defaultChecked={required}
          label={`Require a residency statement on the online request form (${rule.citation})`}
        />
        <p className="m-0 max-w-prose text-sm">
          When this is on, a request sent online must say which of the listed descriptions fits the
          requester. A request that gives no statement, or none of the listed ones, can then be
          denied for not stating residency. Requests staff log by hand never need a statement.
        </p>
      </ActionForm>
    </main>
  )
}
