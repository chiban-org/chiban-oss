import { err, ok, type Result } from '@/types/result'

export interface Item {
  key: string
  text: string
  citation?: string
}

export type ItemLineError = 'item_line_malformed'

function itemOf(line: string): Item | null {
  const parts = line.split('|').map((p) => p.trim())
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => p === '')) return null
  const [key = '', text = '', citation] = parts
  return citation === undefined ? { key, text } : { key, text, citation }
}

export function itemLines(text: string): Result<Item[], ItemLineError> {
  const items: Item[] = []
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue
    const item = itemOf(line)
    if (item === null) return err('item_line_malformed')
    items.push(item)
  }
  return ok(items)
}
