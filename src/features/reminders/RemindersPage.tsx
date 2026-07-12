import { FeaturePage } from '../../shared/components/FeaturePage'
import { MetricCard } from '../../shared/components/MetricCard'
import { Panel } from '../../shared/components/Panel'

export function RemindersPage() {
  return (
    <FeaturePage
      primaryAction="Create Reminder"
      secondaryAction="Calendar"
      subtitle="Schedule quick prompts, follow-ups, and recurring task reminders."
      title="Reminders"
    >
      <MetricCard detail="No reminders due right now." label="Due Today" value="0" />
      <MetricCard detail="Recurring reminder templates." label="Recurring" value="0" />
      <MetricCard detail="Desktop notifications planned." label="Alerts" value="Off" />
      <Panel title="Reminder Queue">
        <p className="placeholder-copy">Upcoming reminders will be grouped by today, next, and later.</p>
      </Panel>
    </FeaturePage>
  )
}
