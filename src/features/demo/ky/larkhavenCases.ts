import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { citationFineSchedule } from '@/db/schema'
import { issueCitation } from '@/features/citations/issue'
import { LARKHAVEN_FINE } from '@/features/demo/ky/larkhavenConfig'
import {
  businessDaysBefore,
  day,
  type LarkhavenContext,
  noonOf,
  weekdayOnOrBefore,
} from '@/features/demo/ky/larkhavenContext'
import { LARKHAVEN_STORIES } from '@/features/demo/ky/larkhavenStories'
import { must } from '@/features/demo/seedPermitSupport'
import { moveEnforcementCase, openEnforcementCase } from '@/features/enforcement/cases'
import { designateEnforcementOfficer } from '@/features/enforcement/designations'
import { recordFinding } from '@/features/enforcement/findings'
import { resolveParcelId } from '@/features/parcels/resolveParcelId'
import { logRequest } from '@/features/rtk/requests'

const TALL_GRASS_PARCEL = '012-00-00-001.00'
const TALL_GRASS_ADDRESS = '9 Mill Creek Road'
const OWNER_NAME = 'Hollowell, Tamsin'
const OWNER_ADDRESS = 'PO Box 301, Larkhaven, KY 40000'
const FINDING_FACTS =
  'Grass and weeds on the lot stand well above the height the ordinance allows, along the Mill Creek Road frontage.'

export async function designateLarkhavenOfficer(ctx: LarkhavenContext): Promise<void> {
  must(
    await designateEnforcementOfficer(
      ctx.db,
      ctx.cast.admin,
      {
        userId: ctx.officer.userId,
        title: 'Code Enforcement Officer',
        adoptingAuthority: 'City Council',
        adoptedOn: day(ctx, -400),
      },
      ctx.signal,
    ),
    'designate the code enforcement officer',
  )
}

async function fineEntryId(ctx: LarkhavenContext): Promise<string> {
  const [entry] = await ctx.db
    .select({ id: citationFineSchedule.id })
    .from(citationFineSchedule)
    .where(eq(citationFineSchedule.ordinanceSection, LARKHAVEN_FINE.ordinanceSection))
  if (entry === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'The Larkhaven fine schedule entry is missing')
  }
  return entry.id
}

export async function seedLarkhavenTallGrass(ctx: LarkhavenContext): Promise<void> {
  const officer = ctx.officer
  const parcel = must(
    await resolveParcelId(ctx.db, { value: TALL_GRASS_PARCEL }, ctx.signal),
    'case parcel',
  )
  const foundOn = weekdayOnOrBefore(day(ctx, -14))
  const opened = must(
    await openEnforcementCase(
      ctx.db,
      officer,
      { parcelId: parcel.parcelId, locationText: TALL_GRASS_ADDRESS },
      ctx.signal,
      noonOf(foundOn),
    ),
    'open case',
  )
  must(
    await moveEnforcementCase(
      ctx.db,
      officer,
      { caseId: opened.caseId, purpose: 'investigate', expectedRowVersion: 1 },
      ctx.signal,
      noonOf(foundOn),
    ),
    'investigate',
  )
  const finding = must(
    await recordFinding(
      ctx.db,
      officer,
      {
        caseId: opened.caseId,
        provisionKind: 'other_local_ordinance',
        provisionRef: LARKHAVEN_FINE.ordinanceSection,
        facts: FINDING_FACTS,
        inspectionDate: foundOn,
      },
      ctx.signal,
      noonOf(foundOn),
    ),
    'finding',
  )
  const issuedOn = day(ctx, -12)
  must(
    await issueCitation(
      ctx.db,
      ctx.store,
      officer,
      {
        caseId: opened.caseId,
        findingId: finding.findingId,
        fineEntryId: await fineEntryId(ctx),
        issuedOn,
        issuedAtMinute: 600,
        violatorName: OWNER_NAME,
        violatorAddress: OWNER_ADDRESS,
        offenseOn: foundOn,
        offenseAtMinute: 540,
        facts: FINDING_FACTS,
        service: { method: 'personal' },
        deliveredToOfficial: { name: 'Larkhaven City Clerk', on: issuedOn },
      },
      ctx.signal,
      noonOf(issuedOn),
    ),
    'issue citation',
  )
}

export async function seedLarkhavenRecordsRequest(ctx: LarkhavenContext): Promise<void> {
  const receivedOn = businessDaysBefore(ctx.today, 2)
  must(
    await logRequest(
      ctx.db,
      ctx.custodian,
      {
        receivedOn,
        receivedVia: 'email',
        requesterName: 'Morgan Tilley',
        requesterContact: 'morgan.tilley@example.test',
        description: LARKHAVEN_STORIES.recordsRequest,
        residencyCategory: 'individual',
      },
      ctx.signal,
      noonOf(receivedOn),
    ),
    'log open records request',
  )
}
