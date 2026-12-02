import { sql } from 'drizzle-orm'
import type { Actor } from '@/features/auth/actor'
import { loadActor } from '@/features/auth/actor'
import type { TestDb } from '@/test/db'

const signal = new AbortController().signal

export async function countDemoRows(handle: TestDb): Promise<Record<string, number>> {
  const result = await handle.db.execute<{ t: string; n: number }>(sql`
    select 'users' as t, count(*)::int as n from users
    union all select 'user_roles', count(*)::int from user_roles
    union all select 'role_capabilities', count(*)::int from role_capabilities
    union all select 'town_settings', count(*)::int from town_settings
    union all select 'parcels', count(*)::int from parcels
    union all select 'parcel_aliases', count(*)::int from parcel_aliases
    union all select 'lineage_events', count(*)::int from parcel_lineage_events
    union all select 'alias_overrides', count(*)::int from alias_overrides
    union all select 'import_exceptions', count(*)::int from import_exceptions
    union all select 'import_runs', count(*)::int from import_runs
    union all select 'record_links', count(*)::int from parcel_record_links
    union all select 'gis_features', count(*)::int from gis_features
    union all select 'config_versions', count(*)::int from config_versions
    union all select 'projects', count(*)::int from projects
    union all select 'applications', count(*)::int from applications
    union all select 'clocks', count(*)::int from clocks
    union all select 'clock_adjustments', count(*)::int from clock_adjustments
    union all select 'fee_assessments', count(*)::int from fee_assessments
    union all select 'fee_overrides', count(*)::int from fee_overrides
    union all select 'appeals', count(*)::int from appeals
    union all select 'code_edition_records', count(*)::int from code_edition_records
    union all select 'regional_impact_notices', count(*)::int from regional_impact_notices
    union all select 'attestations', count(*)::int from attestations
    union all select 'ledger_entries', count(*)::int from ledger_entries
    union all select 'ledger_allocations', count(*)::int from ledger_allocations
    union all select 'receipts', count(*)::int from receipts
    union all select 'payment_attempts', count(*)::int from payment_attempts
    union all select 'processor_accounts', count(*)::int from processor_accounts
    union all select 'license_checks', count(*)::int from license_checks
    union all select 'audit_log', count(*)::int from audit_log
    union all select 'documents', count(*)::int from documents
    union all select 'document_versions', count(*)::int from document_versions
    union all select 'files', count(*)::int from files
    union all select 'preservation_records', count(*)::int from preservation_records
    union all select 'document_text', count(*)::int from document_text
    union all select 'retention_assignments', count(*)::int from retention_assignments
    union all select 'legal_holds', count(*)::int from legal_holds
    union all select 'review_assignments', count(*)::int from review_assignments
    union all select 'review_comments', count(*)::int from review_comments
    union all select 'application_snapshots', count(*)::int from application_snapshots
    union all select 'board_packets', count(*)::int from board_packets
    union all select 'board_packet_links', count(*)::int from board_packet_links
    union all select 'contractor_claims', count(*)::int from contractor_claims
    union all select 'notification_outbox', count(*)::int from notification_outbox
    union all select 'inspections', count(*)::int from inspections
    union all select 'inspection_item_results', count(*)::int from inspection_item_results
    union all select 'calendar_pushes', count(*)::int from calendar_pushes
    union all select 'inspector_calendars', count(*)::int from inspector_calendars
    union all select 'certificates', count(*)::int from certificates_of_occupancy
    union all select 'exports', count(*)::int from exports
    union all select 'export_targets', count(*)::int from export_targets
    union all select 'cutover_rows', count(*)::int from cutover_rows
    union all select 'cutover_reconciliations', count(*)::int from cutover_reconciliations
    union all select 'migration_batches', count(*)::int from migration_batches
    union all select 'migration_items', count(*)::int from migration_items
    union all select 'historical_records', count(*)::int from historical_records
    union all select 'health_alerts', count(*)::int from health_alerts
    union all select 'alert_tests', count(*)::int from alert_tests
    union all select 'job_runs', count(*)::int from job_runs
    union all select 'enforcement_cases', count(*)::int from enforcement_cases
    union all select 'complaints', count(*)::int from complaints
    union all select 'enforcement_orders', count(*)::int from enforcement_orders
    union all select 'order_service_events', count(*)::int from order_service_events
    union all select 'order_court_steps', count(*)::int from order_court_steps
    union all select 'enforcement_appeals', count(*)::int from enforcement_appeals
    union all select 'enforcement_fines', count(*)::int from enforcement_fines
    union all select 'counsel_referrals', count(*)::int from counsel_referrals
    union all select 'counsel_outcomes', count(*)::int from counsel_outcomes
    union all select 'town_sections', count(*)::int from town_sections
  `)
  return Object.fromEntries(result.rows.map((r) => [r.t, r.n]))
}

export async function demoActorOf(handle: TestDb, local: string): Promise<Actor> {
  const row = await handle.db.query.users.findFirst({
    where: (u, { eq }) => eq(u.email, `${local}@alderpond.example`),
  })
  return (await loadActor(handle.db, row?.id ?? '', signal)) as Actor
}
