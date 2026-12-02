// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { type ChecklistItem, NoticeChecklist } from '@/components/notices/NoticeChecklist'

afterEach(cleanup)

const ITEMS: ChecklistItem[] = [
  {
    itemId: '1',
    channel: 'Verified mail',
    recipientName: 'Pat Heron',
    recipientAddress: '12 Heron Lane',
    dueOn: 'April 4, 2027',
    proof: null,
    state: 'missing',
  },
  {
    itemId: '2',
    channel: 'Newspaper',
    recipientName: 'Alder Pond Ledger',
    recipientAddress: null,
    dueOn: 'March 31, 2027',
    proof: null,
    state: 'missing',
  },
]

function markup(items: ChecklistItem[]): string {
  const { container } = render(<NoticeChecklist items={items} noticedOn={null} />)
  const html = container.innerHTML
  cleanup()
  return html
}

describe('a checklist whose items store no recommended day', () => {
  it('renders the same as items that carry no recommended day at all', () => {
    expect(markup(ITEMS.map((i) => ({ ...i, recommendedOn: null })))).toBe(markup(ITEMS))
  })
})
