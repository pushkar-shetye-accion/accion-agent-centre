import net from 'node:net'
import { spawn } from 'node:child_process'

const host = '127.0.0.1'
const port = 3030

function portOpen() {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port })
    const done = (open) => {
      socket.removeAllListeners()
      socket.destroy()
      resolve(open)
    }
    socket.setTimeout(400)
    socket.once('connect', () => done(true))
    socket.once('timeout', () => done(false))
    socket.once('error', () => done(false))
  })
}

if (await portOpen()) {
  console.log(`Reusing the dev server already on http://${host}:${port}`)
  process.exit(0)
}

const child = spawn('bun', ['run', 'dev'], { stdio: 'inherit' })

function stop(signal) {
  if (!child.killed) child.kill(signal)
}

process.on('SIGINT', () => stop('SIGINT'))
process.on('SIGTERM', () => stop('SIGTERM'))

child.on('exit', (code, signal) => {
  process.exit(signal ? 1 : (code ?? 1))
})
