import type { PublishError } from '@/features/config/publishChecks'
import { errorCopy } from '@/server/actionRunner'

export function publishFailureCopy(error: PublishError): string {
  if (error === 'forbidden') return errorCopy('forbidden')
  if (typeof error === 'object' && 'invalid' in error) {
    return error.invalid.map((i) => i.message).join(' ')
  }
  return 'These settings could not be published. Reload the page and try again.'
}
