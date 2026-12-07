import { ME_HEARD_AS } from '@packs/me/lifecycles/appeals'
import { ME_PROJECT_FINAL_APPROVAL } from '@packs/me/lifecycles/project'
import { ME_RELIES_ON_VARIANCE } from '@packs/me/rules/boardOfAppeals'
import type { LinkKind } from '@/features/packs/schema'

export const ME_LINK_KINDS: LinkKind[] = [
  {
    key: 'me.appeal_of',
    label: 'Appeal of',
    shape: 'child',
    from: 'appeal',
    to: 'application',
    targetsMove: true,
    mayReopen: true,
  },
  { key: ME_HEARD_AS, label: 'Heard as', shape: 'heard_as', from: 'appeal', to: 'application' },
  {
    key: ME_RELIES_ON_VARIANCE,
    label: 'Relies on a variance',
    shape: 'prerequisite',
    from: 'application',
    to: 'application',
    unmetText: 'Relies on {number}, which is not valid until its certificate is recorded.',
  },
  {
    key: 'me.project_member',
    label: 'Project member',
    shape: 'project',
    from: 'project_case',
    to: 'application',
    delivers: {
      events: [ME_PROJECT_FINAL_APPROVAL],
      to: {
        caseKinds: ['application'],
        qualifies: { fact: 'outcome', in: ['approved', 'approved_with_conditions'] },
      },
    },
  },
]
