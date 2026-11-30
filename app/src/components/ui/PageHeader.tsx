interface PageHeaderProps {
  title: string
  subtitle: string
  actionLabel?: string
  onAction?: () => void
}

export function PageHeader({
  title,
  subtitle,
  actionLabel,
  onAction,
}: PageHeaderProps) {
  return (
    <div className="page-head">
      <div>
        <div className="eyebrow">AGENDA PERSONAL</div>
        <h1>{title}</h1>
        {subtitle && <div className="date">{subtitle}</div>}
      </div>
      {actionLabel && (
        <button
          type="button"
          className="primary"
          onClick={onAction}
          title={onAction ? actionLabel : 'Disponible en una siguiente fase'}
        >
          {actionLabel}
        </button>
      )}
    </div>
  )
}
