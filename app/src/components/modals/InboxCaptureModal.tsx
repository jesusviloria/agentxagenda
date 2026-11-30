import { useState } from 'react'
import type { FormEvent } from 'react'
import { Modal } from '../ui/Modal'

interface InboxCaptureModalProps {
  isOpen: boolean
  onClose: () => void
  onCapture: (content: string) => void
}

function InboxCaptureForm({
  onClose,
  onCapture,
}: Omit<InboxCaptureModalProps, 'isOpen'>) {
  const [content, setContent] = useState('')
  const [error, setError] = useState('')

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmed = content.trim()
    if (!trimmed) {
      setError('Escribe una idea o pendiente para capturar.')
      return
    }
    onCapture(trimmed)
    onClose()
  }

  return (
    <form onSubmit={handleSubmit}>
      <div className="field">
        <label htmlFor="inbox-capture-input">¿Qué quieres guardar?</label>
        <textarea
          id="inbox-capture-input"
          value={content}
          onChange={(event) => {
            setContent(event.target.value)
            if (error) setError('')
          }}
          placeholder="Una idea, pendiente o recordatorio…"
          autoFocus
          required
        />
      </div>

      {error && <p className="form-error">{error}</p>}

      <div className="modal-actions">
        <button type="button" className="secondary" onClick={onClose}>
          Cancelar
        </button>
        <button type="submit" className="primary">
          Guardar en Inbox
        </button>
      </div>
    </form>
  )
}

export function InboxCaptureModal({ isOpen, onClose, onCapture }: InboxCaptureModalProps) {
  return (
    <Modal isOpen={isOpen} title="Captura rápida" onClose={onClose}>
      {isOpen && <InboxCaptureForm onClose={onClose} onCapture={onCapture} />}
    </Modal>
  )
}
