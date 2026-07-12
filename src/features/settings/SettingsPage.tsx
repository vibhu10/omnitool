import { FeaturePage } from '../../shared/components/FeaturePage'
import { MetricCard } from '../../shared/components/MetricCard'
import { Panel } from '../../shared/components/Panel'

export function SettingsPage() {
  return (
    <FeaturePage
      primaryAction="Save Changes"
      secondaryAction="Reset"
      subtitle="Configure workspace behavior, storage preferences, and integration settings."
      title="Settings"
    >
      <MetricCard detail="Current interface mode." label="Theme" value="Dark" />
      <MetricCard detail="Storage adapter placeholder." label="Storage" value="Local" />
      <MetricCard detail="External service connections." label="Integrations" value="0" />
      <Panel title="Preferences">
        <div className="settings-list">
          <span>Launch on startup</span>
          <span>Off</span>
          <span>Compact navigation</span>
          <span>Off</span>
          <span>Telemetry</span>
          <span>Off</span>
        </div>
      </Panel>
    </FeaturePage>
  )
}
