// @vitest-environment jsdom
import { NH_DIRECT_ISSUE_SWITCH } from '@packs/nh/lifecycles/shared'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { WorkflowSummary } from '@/components/config/ApplicationTypeParts'
import { EditorContextProvider } from '@/components/config/EditorContextProvider'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import { editorContext } from '@/features/config/editorContext'
import { packById, withPackForTest } from '@/features/packs/registry'

afterEach(cleanup)

const NH = packById('nh')
const COUNTER_TEXT = /Staff may issue it at the counter\./

const SWITCHED = NH.starters
  .map((s) => s.applicationType)
  .filter((body) => body.workflow.switches?.[NH_DIRECT_ISSUE_SWITCH] !== undefined)

function renderSummary(body: ApplicationTypeBody) {
  const context = withPackForTest(NH, () => editorContext())
  render(
    <EditorContextProvider value={context}>
      <WorkflowSummary body={body} errors={{}} />
    </EditorContextProvider>,
  )
}

function withCounterSwitch(body: ApplicationTypeBody, on: boolean): ApplicationTypeBody {
  return {
    ...body,
    workflow: { ...body.workflow, switches: { [NH_DIRECT_ISSUE_SWITCH]: on } },
  }
}

describe('the workflow summary', () => {
  it('says staff may issue at the counter when the type turns the direct issue switch on', () => {
    expect(SWITCHED.length).toBeGreaterThan(0)
    for (const body of SWITCHED) {
      renderSummary(withCounterSwitch(body, true))
      expect(screen.getByText(COUNTER_TEXT)).toBeTruthy()
      cleanup()
    }
  })

  it('says nothing about the counter when the switch is off, whatever the old flag says', () => {
    for (const starter of SWITCHED) {
      const body = withCounterSwitch(starter, false)
      renderSummary({ ...body, workflow: { ...body.workflow, allowsDirectIssue: true } })
      expect(screen.queryByText(COUNTER_TEXT)).toBeNull()
      cleanup()
    }
  })
})
