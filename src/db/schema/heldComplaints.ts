import { date, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { COMPLAINT_CHANNELS, complaints, enforcementCases } from './enforcement'
import { citext } from './identity'
import { parcels } from './parcels'

export const heldComplaints = pgTable(
  'held_complaints',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    number: text('number').notNull().unique(),
    channel: text('channel', { enum: COMPLAINT_CHANNELS }).notNull(),
    receivedOn: date('received_on', { mode: 'string' }).notNull(),
    locationText: text('location_text').notNull(),
    parcelId: uuid('parcel_id')
      .notNull()
      .references(() => parcels.id),
    areaKey: text('area_key').notNull(),
    description: text('description').notNull(),
    complainantName: text('complainant_name'),
    complainantEmail: citext('complainant_email'),
    complainantPhone: text('complainant_phone'),
    photoSha256s: text('photo_sha256s').array().notNull().default([]),
    createdBy: uuid('created_by'),
    caseId: uuid('case_id').references(() => enforcementCases.id),
    complaintId: uuid('complaint_id').references(() => complaints.id),
    openedOn: date('opened_on', { mode: 'string' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('held_complaints_open_idx').on(t.caseId)],
)
