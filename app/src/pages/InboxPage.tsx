import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Card } from '../components/ui/Card'
import { PageHeader } from '../components/ui/PageHeader'
import { PAGE_META } from '../data/mockData'
import type { InboxItem, PageId } from '../types/agenda'
import type { BogotaNow } from '../utils/dateTime'
import { formatCapturedLabel } from '../utils/dateTime'

interface InboxPageProps {
  items: InboxItem[]
  now: BogotaNow
  searchQuery: string
  onCaptureItem: (content: string) => void
  onDeleteItem: (id: string) => void
  onConvertToTask: (id: string) => void
  onOpenCaptureModal: () => void
  onNavigate: (page: PageId) => void
}

export function InboxPage({
  items,
  now,
  searchQuery,
  onCaptureItem,
  onDeleteItem,
  onConvertToTask,
  onOpenCaptureModal,
  onNavigate,
}: InboxPageProps) {
  const meta = PAGE_META.inbox
  const [quickText, setQuickText] = useState('')
  const [convertedTitle, setConvertedTitle] = useState<string | null>(null)
  const quickInputRef = useRef<HTMLInputElement | null>(null)

  // Mantener estable el layout al abrir y cerrar el teclado virtual en iOS Safari
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return

    let prevHeight = vv.height
    const handleViewportResize = () => {
      const nextHeight = vv.height
      // Al cerrarse el teclado (aumento significativo de visualViewport.height), evitar desplazamientos residuales
      if (nextHeight - prevHeight > 120 && document.activeElement !== quickInputRef.current) {
        if (window.scrollY > 0 && window.scrollY < 160) {
          window.scrollTo({ top: 0, behavior: 'auto' })
        }
      }
      prevHeight = nextHeight
    }

    vv.addEventListener('resize', handleViewportResize)
    return () => vv.removeEventListener('resize', handleViewportResize)
  }, [])

  const normalizedQuery = searchQuery.trim().toLowerCase()
  const visibleItems = normalizedQuery
    ? items.filter((item) => item.content.toLowerCase().includes(normalizedQuery))
    : items

  const handleQuickSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmed = quickText.trim()
    if (!trimmed) return
    onCaptureItem(trimmed)
    setQuickText('')
  }

  const handleConvert = (item: InboxItem) => {
    onConvertToTask(item.id)
    setConvertedTitle(item.content)
  }

  return (
    <div className="inbox-screen">
      <PageHeader
        title={meta.title}
        subtitle={meta.subtitle}
        actionLabel={meta.actionLabel}
        onAction={onOpenCaptureModal}
      />

      <Card
        title="Por organizar"
        badge={`${items.length} ${items.length === 1 ? 'elemento' : 'elementos'}`}
        narrow
      >
        <form className="capture-bar" onSubmit={handleQuickSubmit}>
          <input
            ref={quickInputRef}
            type="text"
            inputMode="text"
            enterKeyHint="done"
            value={quickText}
            onChange={(event) => setQuickText(event.target.value)}
            onFocus={() => {
              window.setTimeout(() => {
                quickInputRef.current?.scrollIntoView({
                  block: 'nearest',
                  behavior: 'smooth',
                })
              }, 120)
            }}
            placeholder="Captura una idea, pendiente o recordatorio…"
            aria-label="Captura rápida en Inbox"
          />
          <button type="submit" className="primary">
            Capturar
          </button>
        </form>

        {convertedTitle && (
          <div className="notice-bar" role="status">
            <span>
              Convertido en tarea: <strong>{convertedTitle}</strong>
            </span>
            <button
              type="button"
              className="notice-link"
              onClick={() => onNavigate('tasks')}
            >
              Ver en Tareas →
            </button>
          </div>
        )}

        {visibleItems.length > 0 ? (
          <div>
            {visibleItems.map((item) => (
              <div className="list-row" key={item.id}>
                <div className="task-text">
                  <div className="task-title">{item.content}</div>
                  <div className="task-meta">{formatCapturedLabel(item.createdAt, now)}</div>
                </div>
                <div className="row-actions">
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => handleConvert(item)}
                  >
                    Convertir en tarea
                  </button>
                  <button
                    type="button"
                    className="ghost-btn ghost-btn--danger"
                    aria-label={`Eliminar elemento: ${item.content}`}
                    onClick={() => onDeleteItem(item.id)}
                  >
                    Eliminar
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty">
            <strong>
              {normalizedQuery ? 'Sin coincidencias en Inbox' : 'Tu Inbox está despejado'}
            </strong>
            {normalizedQuery
              ? 'Prueba con otra búsqueda.'
              : 'Captura cualquier idea cuando aparezca y organízala después.'}
          </div>
        )}
      </Card>
    </div>
  )
}
