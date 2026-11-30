import type { ReactNode } from 'react'

interface CardProps {
  title?: string
  badge?: string
  headerAction?: ReactNode
  narrow?: boolean
  children: ReactNode
}

export function Card({ title, badge, headerAction, narrow = false, children }: CardProps) {
  return (
    <section className={`card${narrow ? ' card--narrow' : ''}`}>
      {title && (
        <div className="card-head">
          <h2>{title}</h2>
          <div className="card-head-right">
            {badge && <span className="count">{badge}</span>}
            {headerAction}
          </div>
        </div>
      )}
      {children}
    </section>
  )
}
