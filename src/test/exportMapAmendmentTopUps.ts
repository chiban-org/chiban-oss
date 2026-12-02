import { sql } from 'drizzle-orm'

export const MAP_AMENDMENT_TOP_UPS: { table: string; statement: ReturnType<typeof sql> }[] = [
  {
    table: 'map_amendment_recommendations',
    statement: sql`insert into map_amendment_recommendations (application_id, result, voted_on, recorded_by)
      select id, 'approve', '2027-03-10', created_by from applications limit 1`,
  },
  {
    table: 'legislative_transmittals',
    statement: sql`insert into legislative_transmittals (application_id, transmitted_on, recorded_by)
      select id, '2027-03-20', created_by from applications limit 1`,
  },
  {
    table: 'legislative_hearings',
    statement: sql`insert into legislative_hearings (application_id, hearing_on, status, notice_set_id, recorded_by)
      select a.id, '2027-05-06', 'scheduled', ns.id, a.created_by
      from notice_sets ns join applications a on a.id = ns.application_id limit 1`,
  },
  {
    table: 'legislative_actions',
    statement: sql`insert into legislative_actions (application_id, recommendation_id, voted_on, result, path, votes_yes, votes_no, body_size, override, tie_adoption, recorded_by)
      select r.application_id, r.id, '2027-05-20', 'adopted', 'adopted_recommendation', 5, 2, 7, false, false, r.recorded_by
      from map_amendment_recommendations r limit 1`,
  },
  {
    table: 'notice_locations',
    statement: sql`insert into notice_locations (application_id, cross_streets, recorded_by)
      select id, 'Mill Street and Ferry Road', created_by from applications limit 1`,
  },
  {
    table: 'legislative_review_requests',
    statement: sql`insert into legislative_review_requests (application_id, recommendation_id, filed_on, requested_by, requester_name, recorded_by)
      select r.application_id, r.id, '2027-03-20', 'aggrieved_person', 'Rowan Hale', r.recorded_by
      from map_amendment_recommendations r limit 1`,
  },
]
