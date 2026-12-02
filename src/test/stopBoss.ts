import type { PgBoss } from 'pg-boss'

const ADMIN_SHUTDOWN = '57P01'

function ignoreAdminShutdown(error: unknown): void {
  if ((error as { code?: string } | null)?.code === ADMIN_SHUTDOWN) return
  throw error
}

export async function stopBoss(boss: PgBoss): Promise<void> {
  boss.on('error', ignoreAdminShutdown)
  await boss.stop({ graceful: false, close: true })
}
