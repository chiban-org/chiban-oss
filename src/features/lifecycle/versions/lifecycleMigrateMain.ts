import { db, pool } from '@/db/client'
import { lifecycleMigrateMain } from './lifecycleMigrateCli'

const code = await lifecycleMigrateMain(db, process.argv.slice(2))
await pool.end()
process.exit(code)
