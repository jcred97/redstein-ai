const { randomUUID } = require('node:crypto')
const { readFileSync, promises: fs } = require('node:fs')
const { join } = require('node:path')

const filename = 'local-model-idle.json'
const allowedMinutes = [0, 5, 15, 30, 60]
const defaultMinutes = 15

function readIdleMinutes(directory) {
  if (!directory) return defaultMinutes
  try {
    const { idleMinutes } = JSON.parse(readFileSync(join(directory, filename), 'utf8'))
    return allowedMinutes.includes(idleMinutes) ? idleMinutes : defaultMinutes
  } catch {
    return defaultMinutes
  }
}

async function saveIdleMinutes(directory, idleMinutes) {
  if (!allowedMinutes.includes(idleMinutes)) throw new Error('Invalid idle timeout')
  const file = join(directory, filename)
  const temporary = file + '.' + randomUUID() + '.tmp'
  await fs.mkdir(directory, { recursive: true })
  try {
    await fs.writeFile(temporary, JSON.stringify({ idleMinutes }), { flag: 'wx' })
    await fs.rename(temporary, file)
  } finally {
    await fs.rm(temporary, { force: true })
  }
}

module.exports = { readIdleMinutes, saveIdleMinutes }
