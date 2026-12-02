// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { NoticeChecklist } from '@/components/notices/NoticeChecklist'

afterEach(cleanup)

describe('an empty notice checklist', () => {
  it('says no notices are required when no requirement applies', () => {
    render(<NoticeChecklist items={[]} noticedOn={null} noneRequired />)
    expect(screen.getByText('No notices are required for this hearing.')).toBeTruthy()
    expect(screen.queryByText('No notices are listed yet.')).toBeNull()
  })

  it('keeps the listed-yet wording for an empty set that still needs notice', () => {
    render(<NoticeChecklist items={[]} noticedOn={null} />)
    expect(screen.getByText('No notices are listed yet.')).toBeTruthy()
  })
})
