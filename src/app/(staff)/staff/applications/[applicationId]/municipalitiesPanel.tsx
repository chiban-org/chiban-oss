import type { MunicipalitiesPanel as PanelData } from '@/features/boards/municipalitiesPanel'
import { MunicipalitiesForm } from './receiptDeterminationForms'

export function MunicipalitiesPanel({ data }: { data: PanelData | null }) {
  if (data === null) return null
  return (
    <section aria-label="Neighboring municipalities" id="municipalities">
      <h2>Neighboring municipalities</h2>
      <p>{data.municipalities.text}</p>
      {data.canManage ? (
        <details>
          <summary>Record the abutting or included municipalities</summary>
          <MunicipalitiesForm data={data} />
        </details>
      ) : null}
    </section>
  )
}
