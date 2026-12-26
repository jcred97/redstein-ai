import { defineConfig } from 'vite'

export default defineConfig({
  server: {
    watch: { ignored: ['**/image-models/**', '**/chat-models/**'] },
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/image-models/**', '**/chat-models/**'] },
  },
  build: {
    rollupOptions: {
      output: {
        assetFileNames: asset => asset.names.includes('eng.traineddata.gz')
          ? 'assets/eng.traineddata.gz'
          : 'assets/[name]-[hash][extname]',
      },
    },
  },
})
