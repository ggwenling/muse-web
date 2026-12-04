import { fileURLToPath } from 'node:url'
import express from 'express'

export const app = express()

app.get('/api/health', (_request, response) => {
  response.json({ status: 'ok' })
})

if (process.env.NODE_ENV === 'production') {
  const webRoot = fileURLToPath(new URL('../../web/dist/', import.meta.url))
  app.use(express.static(webRoot))
}

if (import.meta.main) {
  const host = process.env.HOST ?? '127.0.0.1'
  const port = Number(process.env.PORT ?? 3001)

  app.listen(port, host).once('listening', () => {
    console.log(`API listening at http://${host}:${port}`)
  })
}
