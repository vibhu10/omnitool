import { FeaturePage } from '../../shared/components/FeaturePage'
import { MetricCard } from '../../shared/components/MetricCard'
import { Panel } from '../../shared/components/Panel'

export function PdfToolsPage() {
  return (
    <FeaturePage
      primaryAction="Import PDFs"
      secondaryAction="Batch Queue"
      subtitle="A launch point for document conversion, compression, merge, split, and signing tools."
      title="PDF Tools"
    >
      <MetricCard detail="Queued documents awaiting processing." label="Queue" value="0 files" />
      <MetricCard detail="Merge, split, compress, convert, sign." label="Tools" value="5" />
      <MetricCard detail="Local-first document handling." label="Privacy" value="Local" />
      <Panel title="Next Modules">
        <ul className="task-list">
          <li>Drag-and-drop PDF imports.</li>
          <li>Composable task queue for batch operations.</li>
          <li>Export presets for web, print, and archive.</li>
        </ul>
      </Panel>
    </FeaturePage>
  )
}
