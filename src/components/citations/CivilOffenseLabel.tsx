import type { CitationRule } from '@/features/packs/schema'

export function CivilOffenseLabel({
  citation,
}: {
  citation: CitationRule['civilOffenseCitation']
}) {
  return (
    <>
      The town has confirmed that this ordinance section says each violation is a civil offense (
      {citation.url === null ? (
        citation.label
      ) : (
        <a href={citation.url} className="underline">
          {citation.label}
        </a>
      )}
      ).
    </>
  )
}
