import { createRoot } from 'react-dom/client'
import './styles/global.css'
import './shared/motion.css'
import { App } from './app/App'

createRoot(document.getElementById('root')!).render(<App />)
