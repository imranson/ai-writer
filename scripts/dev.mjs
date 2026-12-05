import { spawn } from 'node:child_process'
import { readFileSync, watchFile, unwatchFile } from 'node:fs'

const sources = [
  'src/server.ts', 'src/workspace.ts', 'src/core.ts', 'src/context.ts', 'src/client.ts',
  'src/index.html', 'src/studio.css', 'src/login.html', 'src/login.js',
]
let child
let restartTimer
let restarting = false
let stopping = false

function start() {
  child = spawn(process.execPath, ['--env-file-if-exists=.env', '--experimental-strip-types', 'src/server.ts'], { stdio: 'inherit' })
  child.once('exit', (code, signal) => {
    child = undefined
    if (stopping) return
    if (restarting) {
      restarting = false
      start()
    } else {
      console.error('Dev server exited (%s). Waiting for a source edit.', signal ?? code)
    }
  })
}

for (const path of sources) {
  let content = readFileSync(path, 'utf8')
  watchFile(path, { interval: 350 }, (stat) => {
    if (!stat.isFile() || stopping) return
    let next
    try {
      next = readFileSync(path, 'utf8')
    } catch (error) {
      if (error.code === 'ENOENT') return // Editor is replacing the file.
      throw error
    }
    if (next === content) return
    content = next
    clearTimeout(restartTimer)
    restartTimer = setTimeout(() => {
      console.log('Source changed. Restarting dev server.')
      if (child) {
        restarting = true
        child.kill()
      } else {
        start()
      }
    }, 200)
  })
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    stopping = true
    clearTimeout(restartTimer)
    for (const path of sources) unwatchFile(path)
    child?.kill()
  })
}

start()
