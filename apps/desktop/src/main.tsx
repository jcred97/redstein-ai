import React from 'react'
import { createRoot } from 'react-dom/client'
import './style.css'

function Desk() {
  return (
    <>
      <header>
        <span className="monogram" aria-hidden="true">R</span>
        <span className="wordmark">Redstein</span>
      </header>
      <main>
        <h1>My desk</h1>
      </main>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<Desk />)
