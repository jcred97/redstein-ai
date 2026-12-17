import { useId } from 'react'
import { amount } from '../format'
import './SpendingTrend.css'

type SpendingSeries = {
  month: string
  throughDay: string
  totalCentavos: number
  dailyCentavos: number[]
}

const shortMonth = new Intl.DateTimeFormat('en-PH', { month: 'short', timeZone: 'UTC' })
const compactPesos = new Intl.NumberFormat('en-PH', { notation: 'compact', maximumFractionDigits: 2 })
const plotWidth = 600
const plotHeight = 200

function monthName(month: string) {
  return shortMonth.format(new Date(`${month}-01T00:00:00Z`))
}

function dateRange(series: SpendingSeries) {
  const lastDay = Number(series.throughDay.slice(-2))
  return `${monthName(series.month)} 1${lastDay > 1 ? `–${lastDay}` : ''}`
}

function stepPath(series: SpendingSeries, dayCount: number, axisMax: number) {
  const steps = series.dailyCentavos.map((value, index) => {
    const x = (index + 1) * plotWidth / dayCount
    const y = plotHeight * (1 - value / axisMax)
    return `H${x} V${y}`
  })
  return `M0 ${plotHeight} ${steps.join(' ')}`
}

export function SpendingTrend({ dashboard }: { dashboard: SpendingSeries & { comparison: SpendingSeries | null } }) {
  const id = useId()
  const { month, totalCentavos, dailyCentavos, comparison } = dashboard
  const dayCount = Math.max(dailyCentavos.length, comparison?.dailyCentavos.length ?? 0)
  const middleDay = Math.ceil(dayCount / 2)
  const largestTotal = Math.max(totalCentavos, comparison?.totalCentavos ?? 0)
  const stepSize = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, largestTotal / 2))))
  const midpoint = Math.ceil(largestTotal / (2 * stepSize)) * stepSize
  const axisMax = 2 * midpoint
  const selectedPath = axisMax ? stepPath(dashboard, dayCount, axisMax) : ''

  return (
    <section className="finance-card finance-trend" aria-labelledby={id}>
      <h2 id={id}>Spending trend</h2>
      <p className="trend-subtitle">Cumulative spending by day</p>
      <dl className="trend-legend">
        <div>
          <dt><span aria-hidden="true" />{dateRange(dashboard)}</dt>
          <dd>{amount(totalCentavos)}</dd>
        </div>
        {comparison && <div>
          <dt><span className="trend-previous" aria-hidden="true" />{dateRange(comparison)}</dt>
          <dd>{amount(comparison.totalCentavos)}</dd>
        </div>}
      </dl>
      {axisMax > 0 ? <>
        <div className="trend-plot" aria-hidden="true">
          <div className="trend-y-axis">
            {[axisMax, midpoint, 0].map(value => <span key={value}>₱{compactPesos.format(value / 100)}</span>)}
          </div>
          <svg viewBox={`0 0 ${plotWidth} ${plotHeight}`} preserveAspectRatio="none">
            <defs>
              <linearGradient id={id + '-shade'} x1="0" y1="0" x2="0" y2="1">
                <stop stopColor="#e1a0a2" stopOpacity=".24" />
                <stop offset="1" stopColor="#e1a0a2" stopOpacity="0" />
              </linearGradient>
            </defs>
            {[0, plotHeight / 2, plotHeight].map(y => (
              <line key={y} x1="0" x2={plotWidth} y1={y} y2={y} stroke="#333" vectorEffect="non-scaling-stroke" />
            ))}
            {totalCentavos > 0 && <path d={`${selectedPath} V${plotHeight} H0 Z`} fill={`url(#${id}-shade)`} />}
            <path d={selectedPath} fill="none" stroke="#e1a0a2" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
            {comparison && <path d={stepPath(comparison, dayCount, axisMax)} fill="none" stroke="#d4d4d4"
              strokeWidth="1.5" strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />}
          </svg>
          <div className="trend-x-axis">
            <span>Start</span>
            {dayCount >= 4 && <span className="trend-midday" style={{ left: `${middleDay / dayCount * 100}%` }}>Day {middleDay}</span>}
            <span>Day {dayCount}</span>
          </div>
        </div>
        <details>
          <summary>Daily cumulative totals</summary>
          <table aria-label="Cumulative spending by day">
            <thead>
              <tr>
                <th scope="col">Day</th>
                <th scope="col">{monthName(month)}</th>
                {comparison && <th scope="col">{monthName(comparison.month)}</th>}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: dayCount }, (_, index) => {
                const current = dailyCentavos[index]
                const previous = comparison?.dailyCentavos[index]
                return (
                  <tr key={index}>
                    <th scope="row">{index + 1}</th>
                    <td>{current === undefined ? '—' : amount(current)}</td>
                    {comparison && <td>{previous === undefined ? '—' : amount(previous)}</td>}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </details>
      </> : <p className="trend-empty">No spending to chart for these dates.</p>}
    </section>
  )
}
