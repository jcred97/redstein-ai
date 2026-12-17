import type { MotionPreference } from '../../shared/hooks/useMotionPreference'
import { AnimationPreviews } from './AnimationPreviews'

export type AppearanceSettingsProps = {
  motion: MotionPreference
  animationsEnabled: boolean
  onMotionChange: (value: MotionPreference) => void
}

export function AppearanceSettings({ motion, onMotionChange, animationsEnabled }: AppearanceSettingsProps) {
  return (
    <div className="provider-card">
      <div>
        <label>Animations
          <select value={motion} aria-describedby="motion-hint"
            onChange={event => onMotionChange(event.target.value as MotionPreference)}>
            <option value="enabled">Enabled</option>
            <option value="system">System default</option>
            <option value="disabled">Disabled</option>
          </select>
        </label>
        <small id="motion-hint">System default follows the Windows animation setting. Changes apply immediately in Redstein.</small>
      </div>
      <AnimationPreviews enabled={animationsEnabled} />
    </div>
  )
}
