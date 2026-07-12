import type { ReactNode } from 'react'

type FeaturePageProps = {
  title: string
  subtitle: string
  primaryAction: string
  secondaryAction?: string
  children: ReactNode
}

export function FeaturePage({
  title,
  subtitle,
  primaryAction,
  secondaryAction,
  children,
}: FeaturePageProps) {
  return (
    <section className="feature-page">
      <div className="feature-header">
        <div className="feature-copy">
          <p className="eyebrow">Workspace</p>
          <h3>{title}</h3>
          <p>{subtitle}</p>
        </div>

        <div className="feature-command">
          <div className="pulse-ring" aria-hidden="true" />
          <div className="action-row">
            {secondaryAction ? (
              <button className="button button-secondary" type="button">
                {secondaryAction}
              </button>
            ) : null}
            <button className="button button-primary" type="button">
              {primaryAction}
            </button>
          </div>
          <p>Ready for local-first workflows</p>
        </div>
      </div>

      <div className="feature-grid">{children}</div>
    </section>
  )
}
