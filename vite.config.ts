import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// GitHub Pages sert le site sous /releve-site/
export default defineConfig({
  base: process.env.BASE_PATH ?? '/releve-site/',
  plugins: [react()],
  worker: { format: 'es' },
  define: { __BUILD__: JSON.stringify(Date.now().toString(36)) },
})
