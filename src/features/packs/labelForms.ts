import type { LabelForms } from '@/features/packs/schema'

export function withArticle(forms: LabelForms): string {
  return `${forms.article} ${forms.singular}`
}

export function capitalisedWithArticle(forms: LabelForms): string {
  const phrase = withArticle(forms)
  return `${phrase.charAt(0).toUpperCase()}${phrase.slice(1)}`
}

export function countedLabel(forms: LabelForms, count?: number): string {
  return count === 1 ? forms.singular : forms.plural
}
