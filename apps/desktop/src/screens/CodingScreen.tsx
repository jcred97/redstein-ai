import { CodingSidebar } from '../coding/CodingSidebar'
import '../coding/Coding.css'

export function CodingScreen({ active, sidebarOpen }: { active: boolean; sidebarOpen: boolean }) {
  if (!active) return null

  return (
    <div className="coding-layout">
      <CodingSidebar open={sidebarOpen} />
      <main className="coding-screen" aria-labelledby="coding-title">
        <svg aria-hidden="true" width="48" height="48" viewBox="0 0 48 48" fill="none"
          stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4" y="7" width="40" height="34" rx="9" />
          <path d="m14 18 6 6-6 6M25 30h9" />
        </svg>
        <h1 id="coding-title">What should we build?</h1>
      </main>
    </div>
  )
}
