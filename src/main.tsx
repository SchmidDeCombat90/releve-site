import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AlpinaProvider } from 'alpina-ui'
import 'alpina-ui/styles.css'
import 'alpina-ui/fonts.css'
import 'maplibre-gl/dist/maplibre-gl.css'
import './site.css'
import App from './App'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AlpinaProvider locale="fr-CH">
      <App />
    </AlpinaProvider>
  </StrictMode>,
)
