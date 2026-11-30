import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The app bundles the files in ../data so the graph, past events and saved
// runs still work when the API is not running.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    fs: { allow: ['..'] },
    proxy: { '/api': 'http://localhost:8000' },
  },
})
