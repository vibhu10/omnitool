import { FeaturePage } from '../../shared/components/FeaturePage'
import { MetricCard } from '../../shared/components/MetricCard'
import { Panel } from '../../shared/components/Panel'

export function ScreenRecorderPage() {
  return (
    <FeaturePage
      primaryAction="New Recording"
      secondaryAction="Open Library"
      subtitle="Prepare screen, window, and audio capture workflows for desktop sessions."
      title="Screen Recorder"
    >
      <MetricCard detail="Ready to connect Electron capture APIs." label="Capture Mode" value="Screen" />
      <MetricCard detail="Default export target for recordings." label="Output" value="MP4" />
      <MetricCard detail="Placeholder for recent capture history." label="Recent Clips" value="0" />
      <Panel title="Recorder Pipeline">
        <ul className="task-list">
          <li>Select a display or app window.</li>
          <li>Choose microphone and system audio sources.</li>
          <li>Save recordings into the OmniTool library.</li>
        </ul>
      </Panel>
    </FeaturePage>
  )
}
