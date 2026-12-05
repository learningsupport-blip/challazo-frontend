import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// Tests only. The app's dev server and build use vite.config.js.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.js'],
    include: ['src/**/*.test.{js,jsx}'],
  },
})
