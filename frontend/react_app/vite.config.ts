import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// `/api` is proxied to the local FastAPI server (uvicorn on :8000) in dev and preview.
// On Vercel the same path is served by the Python function in /api/index.py.
const apiProxy = {
  '/api': { target: process.env.API_PROXY_TARGET || 'http://localhost:8000', changeOrigin: true, timeout: 120_000, proxyTimeout: 120_000 },
}

export default defineConfig({
  base: '/',
  plugins: [react()],
  server: { port: 3000, host: '0.0.0.0', proxy: apiProxy },
  preview: { port: 4173, proxy: apiProxy },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom'],
          flow: ['reactflow'],
          markdown: ['react-markdown', 'remark-gfm'],
        },
      },
    },
  },
})
