import { useEffect, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'

interface ModalProps {
  isOpen: boolean
  title: string
  onClose: () => void
  children: ReactNode
}

interface ViewportBox {
  height: number
  offsetTop: number
}

export function Modal({ isOpen, title, onClose, children }: ModalProps) {
  const [viewport, setViewport] = useState<ViewportBox | null>(null)

  useEffect(() => {
    if (!isOpen) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', handleKeyDown)

    const vv = window.visualViewport
    const syncViewport = () => {
      if (!vv) return
      setViewport({
        height: Math.round(vv.height),
        offsetTop: Math.round(vv.offsetTop),
      })
    }

    if (vv) {
      syncViewport()
      vv.addEventListener('resize', syncViewport)
      vv.addEventListener('scroll', syncViewport)
    }

    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
      if (vv) {
        vv.removeEventListener('resize', syncViewport)
        vv.removeEventListener('scroll', syncViewport)
      }
      setViewport(null)
    }
  }, [isOpen, onClose])

  if (!isOpen) return null

  const overlayStyle = viewport
    ? ({
        '--vv-height': `${viewport.height}px`,
        '--vv-offset-top': `${viewport.offsetTop}px`,
      } as CSSProperties)
    : undefined

  return (
    <div
      className="overlay show"
      style={overlayStyle}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose()
        }
      }}
    >
      <div className="modal">
        <div className="modal-head">
          <h2>{title}</h2>
          <button
            type="button"
            className="iconbtn"
            aria-label="Cerrar"
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <div className="modal-content">{children}</div>
      </div>
    </div>
  )
}
