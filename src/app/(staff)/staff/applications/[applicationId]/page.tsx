import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { NoPermission } from '@/components/staff/NoPermission'
import { hasFullRecordAccess } from '@/features/access/roles'
import { getLimitedApplicationView } from '@/features/applications/limitedApplicationView'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { requireStaffContext, type StaffContext } from '@/server/requireStaff'
import { CorePage } from './corePage'
import { loadInspectorWork, seesInspectorView } from './inspectorData'
import { InspectorRecord } from './inspectorRecord'
import { LimitedRecord } from './limitedRecord'
import { loadAll } from './pageData'
import { PinnedPage } from './pinnedPage'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface Props {
  params: Promise<{ applicationId: string }>
}

async function limitedPage(ctx: StaffContext, applicationId: string) {
  const view = await getLimitedApplicationView(ctx.db, ctx.actor, applicationId, ctx.signal)
  if (view === null) return <NoPermission title="Application" action="open this application" />
  return <LimitedRecord view={view} />
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { applicationId } = await params
  if (!UUID.test(applicationId)) return { title: 'Application' }
  const ctx = await requireStaffContext()
  const number = hasFullRecordAccess(ctx.actor)
    ? (await getStaffApplicationView(ctx.db, ctx.actor, applicationId, new Date(), ctx.signal))
        ?.number
    : (await getLimitedApplicationView(ctx.db, ctx.actor, applicationId, ctx.signal))?.number
  return { title: number === undefined ? 'Application' : `Application ${number}` }
}

export default async function StaffApplicationPage({ params }: Props) {
  const { applicationId } = await params
  if (!UUID.test(applicationId)) notFound()
  const ctx = await requireStaffContext()
  if (!hasFullRecordAccess(ctx.actor)) return await limitedPage(ctx, applicationId)
  const loaded = await loadAll(ctx, applicationId)
  if (loaded === null) notFound()
  if (await seesInspectorView(ctx, loaded)) {
    const work = await loadInspectorWork(ctx, loaded.inspections)
    return <InspectorRecord input={loaded} work={work} viewerId={ctx.actor.userId} />
  }
  return loaded.caseSections === null
    ? await CorePage({ ctx, loaded })
    : await PinnedPage({ ctx, loaded })
}
