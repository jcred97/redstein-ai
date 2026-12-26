import type { Speed } from '../../bridge/models'
import { OptionPicker } from './ModelPicker'

const speeds: Speed[] = ['normal', 'fast', 'ultrafast']
const labels = { normal: 'Normal', fast: 'Fast', ultrafast: 'Ultrafast' }
const hints = {
  normal: 'Standard processing',
  fast: 'Faster replies · Higher usage or cost',
  ultrafast: 'Fastest replies · Highest usage or cost',
}

export function SpeedPicker({ choices, speed, disabled, onChoose }: {
  choices: Speed[]
  speed: Speed
  disabled: boolean
  onChoose: (value: Speed) => void
}) {
  if (choices.length < 2) return null
  return <OptionPicker title="Speed" className="speed-picker" choices={speeds} available={choices} value={speed}
    labels={labels} hints={hints} disabled={disabled} onChoose={onChoose} />
}
