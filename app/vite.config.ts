import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { agendaPwaPlugin } from './pwaPlugin.ts'

const ALLOWED_HOSTS = ['jon-tiny-rays-requires.trycloudflare.com']

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), agendaPwaPlugin()],
  server: {
    allowedHosts: ALLOWED_HOSTS,
  },
  preview: {
    allowedHosts: ALLOWED_HOSTS,
  },
})
