// Configuration de Vite pour l'interface (tâche U1).
//
//   npm run dev       interface sur http://localhost:5173, branchée sur l'API réelle
//   npm run dev:mock  mode simulé : aucune API, réponses tirées de docs/api.md
//
// L'interface appelle toujours /api/... : Vite relaie ces appels vers API_URL
// (http://127.0.0.1:8000 par défaut, l'adresse de uvicorn) en retirant le préfixe /api.
// Ainsi /api/schema devient GET /schema sur l'API, sans réglage CORS côté FastAPI.
// vite preview, qui sert l'interface dans Docker Compose (tâche I1), reprend le même relais.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// 127.0.0.1 plutôt que localhost : sous Windows, localhost essaie d'abord ::1, où uvicorn n'écoute pas.
const apiUrl = process.env.API_URL || 'http://127.0.0.1:8000'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: apiUrl,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
})
