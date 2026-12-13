import '@fontsource-variable/geist'
import './FinanceScreen.css'

export function FinanceScreen() {
  return (
    <main className="finance-screen" aria-label="Finance">
      <div className="finance-frame">
        <h1>Overview</h1>
        <section>
          <h2>No expense groups yet</h2>
          <p>Spending totals and recent expenses will appear here once an expense group is available.</p>
        </section>
      </div>
    </main>
  )
}
