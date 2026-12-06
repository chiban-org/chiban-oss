import { CourtRulingForms } from '@/components/appeals/CourtRulingForm'
import { PropertyLocationForm } from '@/components/applications/PropertyLocationForm'
import { CasePanel } from '@/components/lifecycle/CasePanel'
import { recordMoveAction } from './caseMoveActions'
import type { CaseSections } from './caseSections'
import { recordCourtRulingAction } from './courtRulingActions'
import { LegislativeHearingSection } from './legislativeHearingSection'
import { recordPropertyLocationAction } from './propertyLocationActions'
import { type RoutedFormInput, RoutedMoveForm } from './routedMoveForm'

export function CaseSectionsView({
  sections,
  input,
}: {
  sections: CaseSections | null
  input: Omit<RoutedFormInput, 'panel'>
}) {
  if (sections === null) return null
  const { panel, canRecord, today } = sections
  return (
    <>
      <CasePanel
        panel={panel}
        action={recordMoveAction}
        renderForm={(move) => <RoutedMoveForm input={{ ...input, panel }} move={move} />}
      />
      {sections.location === null ? null : (
        <PropertyLocationForm
          applicationId={panel.ref.id}
          locationText={sections.location.text}
          canRecord={canRecord}
          action={recordPropertyLocationAction}
        />
      )}
      {canRecord ? (
        <CourtRulingForms court={sections.court} today={today} action={recordCourtRulingAction} />
      ) : null}
      {sections.legislative === null ? null : (
        <LegislativeHearingSection
          applicationId={panel.ref.id}
          hearings={sections.legislative.hearings}
          notices={sections.legislative.notices}
          canRecord={canRecord}
          offersHearing={sections.legislative.offersHearing}
          today={today}
        />
      )}
    </>
  )
}
