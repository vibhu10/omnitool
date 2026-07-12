import { FeaturePage } from '../../shared/components/FeaturePage'
import { MetricCard } from '../../shared/components/MetricCard'
import { Panel } from '../../shared/components/Panel'

export function WebsiteInspectorPage() {
  return (
    <FeaturePage
      primaryAction="Inspect URL"
      secondaryAction="View Reports"
      subtitle="Collect metadata, headers, link health, assets, and page quality signals."
      title="Website Inspector"
    >
      <MetricCard detail="No scan has run in this workspace." label="Latest Scan" value="None" />
      <MetricCard detail="Metadata, links, assets, performance." label="Checks" value="4" />
      <MetricCard detail="Report output target." label="Export" value="JSON" />
      <Panel title="Inspector Inputs">
        <div className="mock-input">https://example.com</div>
      </Panel>
    </FeaturePage>
  )
}
