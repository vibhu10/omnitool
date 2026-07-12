import type { ReactNode } from 'react'

type PanelProps = {
  title: string
  children: ReactNode
}

export function Panel({ title, children }: PanelProps) {
  return (
    <article className="panel">
      <h4>{title}</h4>
      {children}
    </article>
  )
}
