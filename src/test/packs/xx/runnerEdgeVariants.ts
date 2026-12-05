import { mapState, mapTransition, xxLifecycleWith } from './lifecycleVariants'

export const UNMAPPED_STATE_NAME = xxLifecycleWith((l) =>
  mapTransition('abandon', { to: 'unmapped' })(mapState('abandoned', { key: 'unmapped' })(l)),
)
