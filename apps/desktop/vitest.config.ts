import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, 'image-models/**'],
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
  },
})
