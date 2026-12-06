const FORM = /<form\b[\s\S]*?<\/form>/g
const INPUT = /<input\b[^>]*>/g
const ATTRIBUTE = /\s([\w-]+)="([^"]*)"/g

function attributes(tag: string): Map<string, string> {
  return new Map([...tag.matchAll(ATTRIBUTE)].map((m) => [m[1] ?? '', m[2] ?? '']))
}

export function formsIn(html: string): Record<string, string>[] {
  return (html.match(FORM) ?? []).map((form) =>
    Object.fromEntries(
      (form.match(INPUT) ?? []).flatMap((tag) => {
        const found = attributes(tag)
        const name = found.get('name')
        return name === undefined ? [] : [[name, found.get('value') ?? '']]
      }),
    ),
  )
}

export function routedSection(html: string, form: string): string {
  const marker = `data-form="${form}"`
  const start = html.indexOf(marker)
  if (start === -1) return ''
  const ends = [
    html.indexOf('data-form="', start + marker.length),
    html.indexOf('</section>', start),
  ]
  const end = Math.min(...ends.filter((at) => at !== -1))
  return html.slice(start, Number.isFinite(end) ? end : undefined)
}
