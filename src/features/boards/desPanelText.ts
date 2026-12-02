import type { suggestProximity } from '@/features/boards/proximitySuggestion'

export function suggestionText(
  s: Awaited<ReturnType<typeof suggestProximity>>,
  distanceFt: number,
): {
  suggestion: string
  distance: string
  within: boolean | null
} {
  if (s.state === 'known' || s.state === 'stale') {
    const feet = s.value.withinFt === null ? null : Math.round(s.value.withinFt)
    return {
      within: s.value.within,
      suggestion: s.value.within
        ? `The map suggests this parcel is within ${distanceFt} feet of a water body.`
        : `The map suggests this parcel is farther than ${distanceFt} feet from any water body.`,
      distance: feet === null ? '' : `Nearest water body: about ${feet} feet from the parcel.`,
    }
  }
  return {
    suggestion: 'The map cannot suggest an answer because the water layer is not usable.',
    distance: '',
    within: null,
  }
}
