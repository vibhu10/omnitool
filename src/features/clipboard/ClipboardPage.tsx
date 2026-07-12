import { FeaturePage } from '../../shared/components/FeaturePage'
import { MetricCard } from '../../shared/components/MetricCard'
import { Panel } from '../../shared/components/Panel'

export function ClipboardPage() {
  return (
    <FeaturePage
      primaryAction="Enable History"
      secondaryAction="Clear"
      subtitle="Capture clipboard entries, pin reusable text, and search previous copies."
      title="Clipboard"
    >
      <MetricCard detail="Clipboard watcher is not attached yet." label="Watcher" value="Paused" />
      <MetricCard detail="Stored clipboard records." label="History" value="0" />
      <MetricCard detail="Entries marked as reusable." label="Pinned" value="0" />
      <Panel title="History Feed">
        <p className="placeholder-copy">Recent clipboard items will appear here after the watcher is wired.</p>
      </Panel>
    </FeaturePage>
  )
}
