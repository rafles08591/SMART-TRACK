// @ts-ignore
import './apiDirecta'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { registrarServiceWorker } from './push'
// @ts-ignore
import { activarDescargasApk } from './descargasApk'

registrarServiceWorker()
activarDescargasApk()

createRoot(document.getElementById('root')!).render(
  <App />,
)
