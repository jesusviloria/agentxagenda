import { Card } from '../components/ui/Card'
import { PageHeader } from '../components/ui/PageHeader'
import { PAGE_META } from '../data/mockData'
import type { PageId } from '../types/agenda'

interface PlaceholderPageProps {
  page: Exclude<PageId, 'today' | 'inbox' | 'tasks' | 'calendar' | 'settings'>
}

export function PlaceholderPage({ page }: PlaceholderPageProps) {
  const meta = PAGE_META[page]

  return (
    <>
      <PageHeader
        title={meta.title}
        subtitle={meta.subtitle}
        actionLabel={meta.actionLabel}
      />

      <Card narrow>
        <div className="empty">
          <strong>{meta.title} en preparación</strong>
          Esta sección forma parte de la navegación principal y se implementará en una fase posterior.
        </div>
      </Card>
    </>
  )
}
