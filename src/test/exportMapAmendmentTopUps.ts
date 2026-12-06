import { sql } from 'drizzle-orm'

export const MAP_AMENDMENT_TOP_UPS: { table: string; statement: ReturnType<typeof sql> }[] = [
  {
    table: 'legislative_hearings',
    statement: sql`insert into legislative_hearings (application_id, hearing_on, status, notice_set_id, recorded_by)
      select a.id, '2027-05-06', 'scheduled', ns.id, a.created_by
      from notice_sets ns join applications a on a.id = ns.application_id limit 1`,
  },
  {
    table: 'notice_locations',
    statement: sql`insert into notice_locations (application_id, cross_streets, recorded_by)
      select id, 'Mill Street and Ferry Road', created_by from applications limit 1`,
  },
]
