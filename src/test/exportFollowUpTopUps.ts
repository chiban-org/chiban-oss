import { sql } from 'drizzle-orm'

export const FOLLOW_UP_TOP_UPS: { table: string; statement: ReturnType<typeof sql> }[] = [
  {
    table: 'follow_up_filings',
    statement: sql`insert into follow_up_filings (application_id, clock_id, kind, filed_on, reference, document_id, recorded_by)
      select c.case_id, c.id, 'map_update', '2027-06-01', 'Map revision 2027-01', gen_random_uuid(), a.created_by
      from clocks c join applications a on c.case_kind = 'application' and a.id = c.case_id limit 1`,
  },
  {
    table: 'follow_up_releases',
    statement: sql`insert into follow_up_releases (application_id, releases_filing_id, released_on, reference, document_id, recorded_by)
      select f.application_id, f.id, '2027-07-01', 'Release 2027-02', gen_random_uuid(), f.recorded_by
      from follow_up_filings f limit 1`,
  },
  {
    table: 'permit_reviews',
    statement: sql`insert into permit_reviews (application_id, clock_id, result, reviewed_on, recorded_by)
      select c.case_id, c.id, 'compliant', '2027-06-01', a.created_by
      from clocks c join applications a on c.case_kind = 'application' and a.id = c.case_id limit 1`,
  },
  {
    table: 'permit_review_hearings',
    statement: sql`insert into permit_review_hearings (review_id, meeting_id, scheduled_by)
      select r.id, m.id, r.recorded_by from permit_reviews r cross join board_meetings m limit 1`,
  },
]
