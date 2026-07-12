import { FeaturePage } from '../../shared/components/FeaturePage'
import { MetricCard } from '../../shared/components/MetricCard'
import { Panel } from '../../shared/components/Panel'

export function NotesPage() {
  return (
    <FeaturePage
      primaryAction="New Note"
      secondaryAction="Pinned"
      subtitle="A fast scratchpad for ideas, reusable snippets, and project notes."
      title="Notes"
    >
      <MetricCard detail="Local note documents." label="Notes" value="0" />
      <MetricCard detail="Frequently reused snippets." label="Pinned" value="0" />
      <MetricCard detail="Draft persistence planned." label="Autosave" value="Ready" />
      <Panel title="Draft Preview">
        <p className="placeholder-copy">Start a note, attach context, and keep it available across tools.</p>
      </Panel>
    </FeaturePage>
  )
}
