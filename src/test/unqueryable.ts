import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'

export const unqueryable = new Proxy(
  {},
  {
    get() {
      throw new AppError(ErrorIds.DB_INVARIANT, 'the database was queried')
    },
  },
) as Db
