import { FeaturePage } from '../../shared/components/FeaturePage'
import { MetricCard } from '../../shared/components/MetricCard'
import { Panel } from '../../shared/components/Panel'

const swatches = ['#7c3aed', '#06b6d4', '#22c55e', '#f59e0b', '#f43f5e']

export function ColorPickerPage() {
  return (
    <FeaturePage
      primaryAction="Pick Color"
      secondaryAction="New Palette"
      subtitle="Sample pixels, convert formats, and collect palettes for product work."
      title="Color Picker"
    >
      <MetricCard detail="Current placeholder selection." label="Selected" value="#7C3AED" />
      <MetricCard detail="HEX, RGB, HSL, CMYK planned." label="Formats" value="4" />
      <MetricCard detail="Saved palette slots." label="Palettes" value="0" />
      <Panel title="Palette Preview">
        <div className="swatch-row">
          {swatches.map((swatch) => (
            <span key={swatch} style={{ backgroundColor: swatch }} title={swatch} />
          ))}
        </div>
      </Panel>
    </FeaturePage>
  )
}
