import { spawn } from 'node:child_process'
import electron from 'electron'
import { createServer } from 'vite'

const server = await createServer({
  server: { host: '127.0.0.1' },
  plugins: [{
    name: 'desktop-dev-styles',
    transformIndexHtml(html) {
      return html.replace("default-src 'self';", "default-src 'self'; style-src 'self' 'unsafe-inline';")
    }
  }]
})

let desktop
try {
  await server.listen()
  server.printUrls()
  const { port } = server.httpServer.address()
  desktop = spawn(electron, ['.', `--desktop-dev-port=${port}`], { stdio: 'inherit' })
  process.once('SIGINT', () => desktop.kill())
  process.once('SIGTERM', () => desktop.kill())
  process.exitCode = await new Promise((resolve, reject) => {
    desktop.once('error', reject)
    desktop.once('exit', code => resolve(code ?? 0))
  })
} finally {
  await server.close()
}
