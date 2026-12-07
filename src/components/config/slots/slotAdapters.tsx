import Link from 'next/link'
import type { EditorProps } from '@/components/config/editorAdapters'
import { AUTHORITY_PAGE, REVIEW_ORDER_PAGE } from '@/features/slots/slotSettings'

function ElsewhereNote({ href, what }: { href: string; what: string }) {
  return (
    <p className="text-sm text-muted-foreground">
      {what} are set on their own page.{' '}
      <Link href={href} className="underline">
        Open it
      </Link>
      .
    </p>
  )
}

export function AuthoritySlotsAdapter(_props: EditorProps) {
  return <ElsewhereNote href={AUTHORITY_PAGE} what="The boards that fill each authority" />
}

export function OrderingSlotsAdapter(_props: EditorProps) {
  return <ElsewhereNote href={REVIEW_ORDER_PAGE} what="The order of combined reviews" />
}
