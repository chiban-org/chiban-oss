import { ME_URLS } from '@packs/me/rules/urls'
import type { Lifecycle } from '@/features/packs/schema'

export const ME_PROJECT_KEY = 'me.project'
export const ME_PROJECT_FINAL_APPROVAL = 'project_final_approval'

export const ME_PROJECT_LIFECYCLE: Lifecycle = {
  key: ME_PROJECT_KEY,
  version: 1,
  caseKind: 'project_case',
  initial: 'awaiting_final_approval',
  states: [
    { key: 'awaiting_final_approval', label: 'Awaiting the last approval', category: 'open' },
    {
      key: 'finally_approved',
      label: 'Finally approved',
      category: 'closed_approved',
      terminal: true,
    },
  ],
  transitions: [
    {
      key: 'final_approval',
      label: 'Last municipal approval',
      from: 'awaiting_final_approval',
      to: 'finally_approved',
      action: {
        type: 'staff_action',
        extraFields: [
          {
            key: 'final_review_board',
            label: 'Board that gave the last municipal approval',
            type: 'select',
            required: true,
            options: [
              { value: 'planning_board', label: 'Planning Board' },
              { value: 'zba', label: 'Board of Appeals' },
            ],
          },
        ],
      },
      actors: ['official'],
      emits: [ME_PROJECT_FINAL_APPROVAL],
      citation: { label: '30-A MRSA §4482-A(1)', url: ME_URLS.title30Asec4482A },
    },
  ],
}
