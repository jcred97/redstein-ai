import './WorkingDots.css'

export function WorkingDots() {
  return (
    <span className="working-dots" aria-hidden="true">
      {Array.from({ length: 9 }, (_, index) => <span key={index} />)}
    </span>
  )
}
